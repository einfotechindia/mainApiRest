// Register (or remove) the Telegram webhook of the Secure Auth bot.
//   node scripts/telegramWebhook.js set https://api.yourdomain.com     -> Telegram will call <url>/v1/secureAuth/telegram/webhook
//   node scripts/telegramWebhook.js remove                             -> back to polling (TELEGRAM_POLLING=true)
//   node scripts/telegramWebhook.js info
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const Telegram = require("../Helpers/TelegramBot");

(async () => {
  const [action, baseUrl] = process.argv.slice(2);
  if (!Telegram.isConfigured()) { console.log("TELEGRAM_BOT_TOKEN / TELEGRAM_BOT_USERNAME are not set in .env"); process.exit(1); }
  try {
    if (action === "set") {
      const secret = `${process.env.TELEGRAM_WEBHOOK_SECRET || ""}`;
      if (!/^https:\/\//.test(`${baseUrl}`) || secret.length < 16) { console.log("need an https base url and TELEGRAM_WEBHOOK_SECRET (16+ characters, letters / digits / _ -)"); process.exit(1); }
      const data = await Telegram.call("setWebhook", { url: `${baseUrl.replace(/\/+$/, "")}/v1/secureAuth/telegram/webhook`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
      console.log(data && data.ok ? "webhook set" : "failed", data && data.description ? data.description : "");
    } else if (action === "remove") {
      const data = await Telegram.call("deleteWebhook", { drop_pending_updates: true });
      console.log(data && data.ok ? "webhook removed" : "failed");
    } else {
      const data = await Telegram.call("getWebhookInfo", {});
      const info = data && data.result ? data.result : {};
      console.log({ url: info.url, pending: info.pending_update_count, lastError: info.last_error_message });
    }
  } catch (error) { console.log("failed:", Telegram.failText(error)); process.exit(1); }
  process.exit(0);
})();
