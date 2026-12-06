// Multi Login (diamondAdmin page /app/multiLogin): an agent / master / admin … makes extra logins for its own account.
// A multi login signs in with its own username and password, but everything it does runs AS the parent account
// (same coins, same downline, same reports). What it may do is limited by `privileges` (see Helpers/MultiLoginGuard.js):
// the token check (Middlewares/VerifyToken.js) refuses every API that none of its privileges allows.
// APIs: /v1/diamond/multiLogin/* (Routes/diamond.route.js → Controllers/Diamond/diamond.controller.js → Services/Reports/multiLogin.service.js).
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const SALT_WORK_FACTOR = 10;

const MultiLoginSchema = new mongoose.Schema(
  {
    // login name, shown as "Client ID" on the page; checkUsername = upper case copy, so "Ram1" and "RAM1" can not both exist
    username: { type: String, required: true, trim: true },
    checkUsername: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    // bcrypt hash (the pre-save hook below hashes it); the plain password is never stored
    password: { type: String, required: true },

    // the account this login works for, and its type at the time it was made
    parentId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    parentUsername: { type: String, required: true },
    parentUserType: { type: String, required: true },

    // { dashboard: true, userList: false, … } — the keys are PRIVILEGES in Helpers/MultiLoginGuard.js
    privileges: { type: mongoose.Schema.Types.Mixed, default: {} },

    // 1 = can log in, 0 = locked by the parent ("S" button on the page)
    status: { type: Number, default: 1 },
    isDeleted: { type: Boolean, default: false },

    // Google Authenticator: off until the multi login turns it on itself (scan QR + one valid code)
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret: { type: String, default: null },

    // one live session per multi login: a new login, a password change or a lock replaces / clears it,
    // and the token check refuses a token whose authToken is not this one
    authenticateToken: { type: String, default: null },
    lastLoginTime: { type: Date, default: null },
    lastIp: { type: String, default: null },

    // who made / last changed it (the parent, or a multi login of the same parent that has "Login User creation")
    createdBy: { type: String, default: "" },
    updatedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

MultiLoginSchema.index({ parentId: 1, isDeleted: 1, createdAt: -1 });

MultiLoginSchema.pre("save", function (next) {
  const login = this;
  if (!login.isModified("password")) return next();
  bcrypt.genSalt(SALT_WORK_FACTOR, function (err, salt) {
    if (err) return next(err);
    bcrypt.hash(login.password, salt, function (err, hash) {
      if (err) return next(err);
      login.password = hash;
      next();
    });
  });
});

// never send the password hash, the 2FA secret or the session token out
MultiLoginSchema.options.toJSON = {
  transform: function (doc, ret) {
    delete ret.password;
    delete ret.twoFactorSecret;
    delete ret.authenticateToken;
    delete ret.__v;
    return ret;
  },
};

module.exports = mongoose.model("MultiLogin", MultiLoginSchema);
