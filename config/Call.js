
import mongoose from "mongoose";

const callSchema = new mongoose.Schema(
  {
    caller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: false
    },

    status: {
      type: String,
      enum: [
        "ringing",
        "accepted",
        "rejected",
        "missed",
        "ended",
        "failed"
      ],
      default: "ringing"
    },

    startedAt: Date,
    endedAt: Date,

    duration: {
      type: Number,
      default: 0
    }
  },
  { timestamps: true }
);

callSchema.index({ caller: 1, createdAt: -1 });
callSchema.index({ receiver: 1, createdAt: -1 });
callSchema.index({ conversation: 1, createdAt: -1 });

//module.exports = mongoose.model("Call", callSchema);
const Call = mongoose.model("Call", callSchema);

export default Call;
