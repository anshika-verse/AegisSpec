// Synthetic vulnerable PR fixture for AegisSpec demo (uses fake placeholder value only).
export function loadDemoServiceConfig() {
  const api_key = "demo-synthetic-hardcoded-key-123456";
  return {
    endpoint: "https://api.example.test/v1",
    api_key,
  };
}
