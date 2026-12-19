#![no_std]
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env, Symbol,
};

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub buyer: Address,
    pub seller: Address,
    pub quantity: i128,
    pub principal: i128,
    pub fee: i128,
    pub deadline: u64,
    pub expires: u64,
    pub grace: u64,
}
#[contracttype]
#[derive(Clone)]
pub struct Deal {
    pub terms: Terms,
    pub used: i128,
    pub paid: i128,
    pub fees: i128,
    pub sequence: u64,
    pub closed: bool,
}
#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    pub operator: Address,
    pub token: Address,
    pub recipient: Address,
    pub paused: bool,
}
const CFG: Symbol = symbol_short!("config");
type Id = BytesN<32>;
fn config(e: &Env) -> Config {
    e.storage().instance().get(&CFG).unwrap()
}
fn save(e: &Env, id: &Id, d: &Deal) {
    e.storage().persistent().set(id, d);
    e.storage().persistent().extend_ttl(id, 100000, 500000);
    e.storage().instance().extend_ttl(100000, 500000);
}
fn pay(e: &Env, to: &Address, n: i128) {
    if n > 0 {
        token::Client::new(e, &config(e).token).transfer(&e.current_contract_address(), to, &n);
    }
}
#[contract]
pub struct Escrow;
#[contractimpl]
impl Escrow {
    pub fn __constructor(
        e: Env,
        admin: Address,
        operator: Address,
        token: Address,
        recipient: Address,
    ) {
        e.storage().instance().set(
            &CFG,
            &Config {
                admin,
                operator,
                token,
                recipient,
                paused: false,
            },
        );
    }
    pub fn settings(e: Env) -> Config {
        config(&e)
    }
    pub fn pause_new_purchases(e: Env, paused: bool) {
        let mut c = config(&e);
        c.admin.require_auth();
        c.paused = paused;
        e.storage().instance().set(&CFG, &c);
    }
    pub fn buy(e: Env, id: Id, t: Terms) {
        let c = config(&e);
        assert!(!c.paused && !e.storage().persistent().has(&id));
        assert!(t.quantity > 0 && t.principal > 0 && t.fee >= 0 && t.buyer != t.seller);
        let total = t.principal.checked_add(t.fee).unwrap();
        total.checked_mul(t.quantity).unwrap();
        assert!(
            e.ledger().timestamp() < t.deadline && t.deadline < t.expires && t.expires < t.grace
        );
        t.buyer.require_auth();
        c.operator.require_auth();
        token::Client::new(&e, &c.token).transfer(&t.buyer, &e.current_contract_address(), &total);
        save(
            &e,
            &id,
            &Deal {
                terms: t,
                used: 0,
                paid: 0,
                fees: 0,
                sequence: 0,
                closed: false,
            },
        );
        e.events().publish((symbol_short!("Purchase"), id), total);
    }
    pub fn get_deal(e: Env, id: Id) -> Deal {
        e.storage().persistent().get(&id).unwrap()
    }
    pub fn quote_remaining(e: Env, id: Id) -> i128 {
        let d = Self::get_deal(e, id);
        if d.closed {
            0
        } else {
            d.terms.principal + d.terms.fee - d.paid - d.fees
        }
    }
    pub fn settle_usage(e: Env, id: Id, cumulative: i128, sequence: u64, root: Id) {
        let c = config(&e);
        c.operator.require_auth();
        let mut d = Self::get_deal(e.clone(), id.clone());
        let t = &d.terms;
        assert!(
            !d.closed
                && sequence > d.sequence
                && cumulative > d.used
                && cumulative <= t.quantity
                && e.ledger().timestamp() < t.grace
        );
        let p = t.principal.checked_mul(cumulative).unwrap() / t.quantity;
        let f = t.fee.checked_mul(cumulative).unwrap() / t.quantity;
        let delta = (p - d.paid, f - d.fees);
        pay(&e, &t.seller, delta.0);
        pay(&e, &c.recipient, delta.1);
        d.sequence = sequence;
        d.paid = p;
        d.fees = f;
        d.used = cumulative;
        save(&e, &id, &d);
        e.events().publish(
            (Symbol::new(&e, "UsageSettled"), id),
            (sequence, cumulative, delta, root),
        );
    }
    pub fn close(e: Env, id: Id, service_failure: bool) {
        config(&e).operator.require_auth();
        let d = Self::get_deal(e.clone(), id.clone());
        assert!(
            service_failure
                || d.used == d.terms.quantity
                || e.ledger().timestamp() >= d.terms.expires
        );
        finish(&e, id, d);
    }
    pub fn refund_expired(e: Env, id: Id) {
        let d = Self::get_deal(e.clone(), id.clone());
        d.terms.buyer.require_auth();
        assert!(e.ledger().timestamp() >= d.terms.grace);
        finish(&e, id, d);
    }
}
fn finish(e: &Env, id: Id, mut d: Deal) {
    assert!(!d.closed);
    let n = d.terms.principal + d.terms.fee - d.paid - d.fees;
    pay(e, &d.terms.buyer, n);
    d.closed = true;
    save(e, &id, &d);
    e.events().publish((symbol_short!("Closed"), id.clone()), n);
    if n > 0 {
        e.events().publish((symbol_short!("Refunded"), id), n);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    #[test]
    fn lifecycle() {
        let e = Env::default();
        let a = || Address::generate(&e);
        let buyer = a();
        let seller = a();
        let token = e.register_stellar_asset_contract_v2(a()).address();
        let addr = e.register(Escrow, (a(), a(), token.clone(), a()));
        let x = EscrowClient::new(&e, &addr);
        let id = Id::from_array(&e, &[1; 32]);
        let mut t = Terms {
            buyer: buyer.clone(),
            seller: seller.clone(),
            principal: 7000,
            quantity: 100,
            fee: 0,
            deadline: 10,
            expires: 20,
            grace: 30,
        };
        assert!(x.try_buy(&id, &t).is_err());
        e.mock_all_auths();
        token::StellarAssetClient::new(&e, &token).mint(&buyer, &7000);
        x.pause_new_purchases(&true);
        assert!(x.try_buy(&id, &t).is_err());
        x.pause_new_purchases(&false);
        t.quantity = i128::MAX;
        assert!(x.try_buy(&id, &t).is_err());
        t.quantity = 100;
        x.buy(&id, &t);
        assert!(x.try_buy(&id, &t).is_err());
        assert!(x.try_close(&id, &false).is_err());
        for (i, v) in [3, 12, 25].iter().enumerate() {
            x.settle_usage(&id, v, &(i as u64 + 1), &id);
        }
        assert_eq!(x.quote_remaining(&id), 5250);
        assert!(x.try_settle_usage(&id, &26, &3, &id).is_err());
        assert!(x.try_settle_usage(&id, &101, &4, &id).is_err());
        x.pause_new_purchases(&true);
        e.ledger().set_timestamp(29);
        assert!(x.try_refund_expired(&id).is_err());
        e.ledger().set_timestamp(30);
        assert!(x.try_settle_usage(&id, &26, &4, &id).is_err());
        x.refund_expired(&id);
        assert!(x.try_refund_expired(&id).is_err());
        let balances = token::Client::new(&e, &token);
        assert_eq!(balances.balance(&buyer), 5250);
        assert_eq!(balances.balance(&seller), 1750);
    }
}
