require("dotenv").config();

const http = require("http");
const app = require("./app");
const connectDB = require("./config/db");
const initializeSocket = require("./socket/socket");

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();

    const server = http.createServer(app);

    initializeSocket(server);

    server.listen(PORT, "0.0.0.0", () => {
      console.log(
        `ChatVerse Backend running on port ${PORT}`
      );
    });

  } catch (error) {
    console.error(
      "Server startup failed:",
      error.message
    );

    process.exit(1);
  }
};

startServer();

//XNO25riU1WsmmO9Z
//akashc0023_db_user
//eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2YjBhYTJiYmNiNWI4MDY1YjViZDI3NWUiLCJpYXQiOjE3OTU5NzMzMzIsImV4cCI6MTc5NjU3ODEzMn0.uVkCnCAHaqaqFx2jP4oyANvAvz7SLZsPQSqFk5erRuc