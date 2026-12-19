export default {
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"],
  async rewrites() {
    return ["/api/v1", "/v1", "/health"].map((path) => ({
      source: path + "/:rest*",
      destination:
        (process.env.API_INTERNAL_URL || "http://127.0.0.1:4000") +
        path +
        "/:rest*",
    }));
  },
};
