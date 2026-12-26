const { getDefaultConfig } = require("expo/metro-config");
const { request } = require("node:http");
const config = getDefaultConfig(__dirname);
// The preview in a browser has its own origin. Forward only the two ticket
// operations to the API on this computer, never cookies or other addresses.
config.server.enhanceMiddleware = (metro) => (req, res, next) => {
  if (
    !["/api/ticket", "/api/ticket?plan=true"].includes(req.url) ||
    !["GET", "POST"].includes(req.method)
  )
    return metro(req, res, next);
  const headers = { authorization: req.headers.authorization ?? "" };
  if (req.method === "POST") {
    headers["content-type"] = "application/json";
    headers["content-length"] = req.headers["content-length"] ?? "0";
  }
  const proxy = request(
    {
      host: "127.0.0.1",
      port: process.env.PORT || 8786,
      path: req.url,
      method: req.method,
      headers,
    },
    (r) => {
      res.writeHead(r.statusCode, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      r.pipe(res);
    },
  );
  proxy.on("error", () => {
    res.writeHead(502);
    res.end();
  });
  req.pipe(proxy);
};
module.exports = config;
