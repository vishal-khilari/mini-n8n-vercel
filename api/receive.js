// api/receive.js
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Only POST");

  console.log("Received reply webhook:", req.body);

  // In a real site you might persist to DB or notify frontend via socket
  return res.status(200).json({ status: "received", data: req.body });
};
