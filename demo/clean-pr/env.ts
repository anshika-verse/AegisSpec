// Clean PR fixture for AegisSpec demo (reads configuration from environment variables).
export function loadCleanServiceConfig() {
  const apiKey = process.env.DEMO_SERVICE_API_KEY ?? "";
  return {
    endpoint: "https://api.example.test/v1",
    apiKey,
  };
}
