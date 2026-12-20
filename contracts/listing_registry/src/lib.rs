#![no_std]
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, String,
};

#[contracttype]
#[derive(Clone)]
pub struct Listing {
    pub seller: Address,
    pub asset: Address,
    pub model: String,
    pub bps: u32,
    pub expires: u64,
    pub terms: BytesN<32>,
}

#[contract]
pub struct Registry;
#[contractimpl]
impl Registry {
    pub fn __constructor(env: Env, usdc: Address) {
        env.storage().instance().set(&symbol_short!("usdc"), &usdc);
    }
    pub fn publish(env: Env, id: String, listing: Listing) {
        listing.seller.require_auth();
        let asset: Address = env
            .storage()
            .instance()
            .get(&symbol_short!("usdc"))
            .unwrap();
        assert!(asset == listing.asset && listing.expires > env.ledger().timestamp());
        assert!(id.len() == 36 && listing.model.len() > 0 && listing.model.len() <= 160);
        assert!((500..=10000).contains(&listing.bps));
        let key = (listing.seller.clone(), id.clone());
        assert!(!env.storage().persistent().has(&key));
        env.storage().persistent().set(&key, &listing);
        env.storage().persistent().extend_ttl(&key, 100000, 500000);
        env.storage().instance().extend_ttl(100000, 500000);
        env.events()
            .publish((symbol_short!("Listed"), listing.seller, id), listing.terms);
    }
    pub fn get(env: Env, seller: Address, id: String) -> Listing {
        env.storage().persistent().get(&(seller, id)).unwrap()
    }
}
