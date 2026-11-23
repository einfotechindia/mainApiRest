// Telegram bot used by Secure Auth (login codes over Telegram).
// Settings (.env): TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET (webhook) or TELEGRAM_POLLING=true (no public URL).
// TELEGRAM_API_BASE is only for tests (a local stand-in for api.telegram.org).
// The bot token is part of the request URL: never log the URL or the axios error object.
const axios = require("axios");

const apiBase = () => `${process.env.TELEGRAM_API_BASE || "https://api.telegram.org"}`.replace(/\/+$/, "");
const botToken = () => `${process.env.TELEGRAM_BOT_TOKEN || ""}`.trim();
const botUsername = () => `${process.env.TELEGRAM_BOT_USERNAME || ""}`.trim().replace(/^@/, "");
const isConfigured = () => Boolean(botToken() && botUsername());

const call = async (method, payload, timeout = 8000) => {
  const response = await axios.post(`${apiBase()}/bot${botToken()}/${method}`, payload, { timeout });
  return response.data;
};

const failText = (error) => (error && error.response ? `status ${error.response.status} ${error.response.data && error.response.data.description ? error.response.data.description : ""}` : error && error.code ? error.code : "request failed");

const sendMessage = async (chatId, text) => {
  if (!isConfigured()) return false;
  try {
    const data = await call("sendMessage", { chat_id: chatId, text: text, disable_web_page_preview: true });
    return Boolean(data && data.ok);
  } catch (error) {
    console.log("Telegram sendMessage failed:", failText(error));
    return false;
  }
};

module.exports = { isConfigured, botUsername, call, sendMessage, failText };
