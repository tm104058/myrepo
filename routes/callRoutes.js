
import express from "express";
const router = express.Router();

// Replace this with your existing session-auth middleware.
const requireLogin = (req, res, next) => {
  if (!req.session?.userId) {
    return res.status(401).json({
      message: "Please log in"
    });
  }

  next();
};

router.get("/ice-servers", requireLogin, async (req, res) => {
  try {
    const domain = process.env.METERED_DOMAIN;
    const apiKey = process.env.METERED_TURN_API_KEY;

    if (!domain || !apiKey) {
      return res.status(503).json({
        message: "TURN service is not configured"
      });
    }

    const url = new URL(
      "/api/v1/turn/credentials",
      domain
    );

    url.searchParams.set("apiKey", apiKey);

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error("Metered credential request failed");
    }

    const iceServers = await response.json();

    res.set("Cache-Control", "private, no-store");

    res.json({ iceServers });
  } catch (error) {
    console.error("ICE configuration error:", error);

    res.status(503).json({
      message: "Unable to retrieve ICE configuration"
    });
  }
});

import Call from "../config/Call.js";

// GET /api/calls/history/:conversationId
router.get("/history/:conversationId", requireLogin, async (req, res) => {
  try {
    const userId = req.session.userId;
    const conversationId = req.params.conversationId;

    // IMPORTANT: Check that the authenticated user belongs
    // to this conversation using your actual Conversation model.

    const calls = await Call.find({
      conversation: conversationId,
      $or: [
        { caller: userId },
        { receiver: userId }
      ]
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate("caller", "username name")
      .populate("receiver", "username name")
      .lean();

    res.json({ calls });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Unable to retrieve call history"
    });
  }
});

export default router;
