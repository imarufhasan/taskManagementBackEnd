const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = require("./app");
const connectDB = require("./src/config/db");

const PORT = process.env.PORT || 5000;


// Database connect

connectDB();


// Server start

app.listen(PORT, ()=>{

    console.log(
      `Server running on port ${PORT}`
    );

});