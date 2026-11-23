// Secure Auth page of the client site: status, Google Authenticator, Telegram, disable. Logic lives in SecureAuth.service.
const Joi = require("joi");
const crypto = require("crypto");
const { SendResponse } = require("../../Helpers/ResponseMapper");
const SecureAuthService = require("../../Services/User/SecureAuth.service");

const otpField = Joi.string().trim().pattern(/^\d{6}$/).messages({ "string.pattern.base": "Code must be 6 digits" });
const schemas = {
  appVerify: Joi.object({ otpCode: otpField.required() }),
  telegramConnect: Joi.object({ password: Joi.string().max(200).required() }),
  disable: Joi.object({ password: Joi.string().max(200).required(), otpCode: otpField.allow("").optional() }),
  adminReset: Joi.object({ username: Joi.string().trim().max(60).required() }),
  adminList: Joi.object({ username: Joi.string().trim().max(60).allow("").optional() }),
};

const run = (name, schema) => async (req, res) => {
  try {
    let body = req.body || {};
    if (schema) {
      const { error, value } = schema.options({ abortEarly: false, allowUnknown: true }).validate(body);
      if (error) return SendResponse(res, "error", "Failed In validation", error.details.map((detail) => detail.message.replace(/\"/g, "")));
      body = value;
    }
    const result = await SecureAuthService[name](req.loggedInUser, body);
    return SendResponse(res, result.status, result.message, result.data);
  } catch (error) {
    console.log(`Something Went Wrong in secureAuth ${name}`, error.message);
    return SendResponse(res, "error", "Something Went Wrong");
  }
};

// Telegram calls this with the secret we gave it in setWebhook; anything else is refused
const telegramWebhook = async (req, res) => {
  const expected = `${process.env.TELEGRAM_WEBHOOK_SECRET || ""}`;
  const given = `${req.headers["x-telegram-bot-api-secret-token"] || ""}`;
  const matches = expected.length >= 16 && given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!matches) return res.status(403).json({ ok: false });
  try { await SecureAuthService.handleTelegramUpdate(req.body); } catch (error) { console.log("secureAuth telegramWebhook", error.message); }
  return res.status(200).json({ ok: true }); // always 200, or Telegram keeps resending the same update
};

module.exports = {
  status: run("status"),
  appSetup: run("appSetup"),
  appVerify: run("appVerify", schemas.appVerify),
  telegramConnect: run("telegramConnect", schemas.telegramConnect),
  disable: run("disable", schemas.disable),
  adminReset: run("adminReset", schemas.adminReset),
  adminList: run("adminList", schemas.adminList),
  telegramWebhook,
};
