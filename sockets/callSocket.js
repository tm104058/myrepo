
//const Call = require("../models/Call");
import Call from "../models/Call.js";
// One active socket per user in this basic implementation.
const onlineUsers = new Map();

// Active call records in this server process.
const activeCalls = new Map();

module.exports = (io) => {

  io.on("connection", (socket) => {

    const userId = socket.userId;

    // Each user joins their private notification room.
    const userRoom = `user:${userId}`;

    socket.join(userRoom);
    onlineUsers.set(userId, socket.id);

    console.log("Calling socket connected:", userId);

    function isParticipant(call, id) {
      return (
        call &&
        (
          call.caller.toString() === id ||
          call.receiver.toString() === id
        )
      );
    }

    function otherParticipant(call, id) {
      return call.caller.toString() === id
        ? call.receiver.toString()
        : call.caller.toString();
    }

    function emitToUser(id, event, payload) {
      io.to(`user:${id}`).emit(event, payload);
    }

    // Initiate call
    socket.on("call:initiate", async (data, ack = () => {}) => {
      try {
        const { receiverId, conversationId } = data || {};

        if (
          !receiverId ||
          !conversationId ||
          receiverId === userId
        ) {
          return ack({ error: "Invalid call request" });
        }

        // IMPORTANT:
        // Verify conversation membership and that these
        // two users are allowed to call each other.
        // Implement this using your existing Conversation model.

        const receiverSocket = onlineUsers.get(receiverId);

        if (!receiverSocket) {
          return ack({ error: "User is offline" });
        }

        const callerBusy = [...activeCalls.values()].some(
          c => c.caller === userId || c.receiver === userId
        );

        const receiverBusy = [...activeCalls.values()].some(
          c => c.caller === receiverId || c.receiver === receiverId
        );

        if (callerBusy || receiverBusy) {
          return ack({ error: "User is busy" });
        }

        const call = await Call.create({
          caller: userId,
          receiver: receiverId,
          conversation: conversationId,
          status: "ringing"
        });

        const callId = call._id.toString();

        activeCalls.set(callId, {
          callId,
          caller: userId,
          receiver: receiverId,
          conversationId,
          status: "ringing"
        });

        emitToUser(receiverId, "call:incoming", {
          callId,
          callerId: userId,
          conversationId
        });

        ack({ success: true, callId });

      } catch (error) {
        console.error(error);
        ack({ error: "Unable to initiate call" });
      }
    });

    // Accept call
    socket.on("call:accept", async ({ callId }, ack = () => {}) => {
      try {
        const call = activeCalls.get(callId);

        if (
          !call ||
          call.receiver !== userId ||
          call.status !== "ringing"
        ) {
          return ack({ error: "Invalid call" });
        }

        call.status = "accepted";
        call.startedAt = new Date();

        await Call.updateOne(
          { _id: callId, receiver: userId, status: "ringing" },
          {
            $set: {
              status: "accepted",
              startedAt: new Date()
            }
          }
        );

        emitToUser(call.caller, "call:accepted", { callId });

        ack({ success: true });

      } catch (error) {
        console.error(error);
        ack({ error: "Unable to accept call" });
      }
    });

    // Reject call
    socket.on("call:reject", async ({ callId }, ack = () => {}) => {
      try {
        const call = activeCalls.get(callId);

        if (!call || call.receiver !== userId) {
          return ack({ error: "Invalid call" });
        }

        await Call.updateOne(
          { _id: callId, receiver: userId, status: "ringing" },
          { $set: { status: "rejected", endedAt: new Date() } }
        );

        emitToUser(call.caller, "call:rejected", { callId });

        activeCalls.delete(callId);

        ack({ success: true });

      } catch (error) {
        console.error(error);
        ack({ error: "Unable to reject call" });
      }
    });

    // Relay SDP offer/answer and ICE candidates.
    const relayEvents = [
      "call:offer",
      "call:answer",
      "call:ice-candidate"
    ];

    for (const event of relayEvents) {
      socket.on(event, (data, ack = () => {}) => {
        const { callId, payload } = data || {};
        const call = activeCalls.get(callId);

        if (
          !call ||
          call.status !== "accepted" ||
          !isParticipant(call, userId) ||
          !payload
        ) {
          return ack({ error: "Unauthorized signaling" });
        }

        const targetId = otherParticipant(call, userId);

        emitToUser(targetId, event, {
          callId,
          payload
        });

        ack({ success: true });
      });
    }

    // End call
    socket.on("call:end", async ({ callId }, ack = () => {}) => {
      try {
        const call = activeCalls.get(callId);

        if (!call || !isParticipant(call, userId)) {
          return ack({ error: "Invalid call" });
        }

        const endedAt = new Date();

        const startedAt = call.startedAt;

        const duration = startedAt
          ? Math.floor((endedAt - startedAt) / 1000)
          : 0;

        await Call.updateOne(
          {
            _id: callId,
            status: { $in: ["ringing", "accepted"] }
          },
          {
            $set: {
              status: "ended",
              endedAt,
              duration
            }
          }
        );

        emitToUser(
          otherParticipant(call, userId),
          "call:ended",
          { callId, duration }
        );

        activeCalls.delete(callId);

        ack({ success: true });

      } catch (error) {
        console.error(error);
        ack({ error: "Unable to end call" });
      }
    });

    // Disconnect
    socket.on("disconnect", () => {
      if (onlineUsers.get(userId) === socket.id) {
        onlineUsers.delete(userId);
      }

      // Do not silently delete calls here.
      // Reconnection and disconnect grace handling
      // should be added for production.
    });

  });
};
