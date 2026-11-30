const jwt = require("jsonwebtoken");

const generateAccessToken = (id) => {
  return jwt.sign(
    { id },
    process.env.JWT_SECRET || "default_jwt_secret",
    {
      expiresIn: "1d", // 1 day
    }
  );
};

const generateRefreshToken = (id) => {
  return jwt.sign(
    { id },
    process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || "default_refresh_secret",
    {
      expiresIn: "7d", // 7 days
    }
  );
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generateToken: generateAccessToken,
};
