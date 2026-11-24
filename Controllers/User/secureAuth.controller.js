// Secure Auth page of the client site: status, Google Authenticator setup, disable. Logic lives in SecureAuth.service.
const Joi = require("joi");
const { SendResponse } = require("../../Helpers/ResponseMapper");
const SecureAuthService = require("../../Services/User/SecureAuth.service");

const otpField = Joi.string().trim().pattern(/^\d{6}$/).messages({ "string.pattern.base": "Code must be 6 digits" });
const schemas = {
  appVerify: Joi.object({ otpCode: otpField.required() }),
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

module.exports = {
  status: run("status"),
  appSetup: run("appSetup"),
  appVerify: run("appVerify", schemas.appVerify),
  disable: run("disable", schemas.disable),
  adminReset: run("adminReset", schemas.adminReset),
  adminList: run("adminList", schemas.adminList),
};
