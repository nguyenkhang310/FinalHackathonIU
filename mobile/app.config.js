module.exports = ({ config }) => ({
  ...config,
  ...(process.env.SHIPCODE_EXPORT === "1"
    ? { experiments: { baseUrl: "/mobile" } }
    : {}),
});
