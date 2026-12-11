
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import * as http from "http";
import mongoose from "mongoose";
import session from "express-session";
//const MongoStore = require("connect-mongo");
import bcrypt from "bcrypt";
import { Server } from "socket.io";
import MongoStoreModule from "connect-mongo";
const MongoStore = MongoStoreModule.default || MongoStoreModule;
//File transfer
import multer from 'multer';
import Call from "./config/Call.js";
//Calling 
import callRoutes from "./routes/callRoutes.js";
//import registerCallSocket from "./sockets/callSocket.js";


//const { CloudinaryStorage } = require('multer-storage-cloudinary');
const storage = multer.memoryStorage();
const upload = multer({
    storage,
    limits: {
        fileSize: 25 * 1024 * 1024 //25 MB
    }
});
import cloudinary from "./config/cloudinary.js";

const APP_BASE_URL = process.env.APP_BASE_URL;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  transports: ["polling", "websocket"]
});
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === "production";

if (!process.env.MONGODB_URI || !process.env.SESSION_SECRET) {
  throw new Error("MONGODB_URI and SESSION_SECRET are required");
}

if (isProduction) {
  app.set("trust proxy", 1);
}

app.use(express.json({ limit: "10kb" }));
app.use(express.static("public"));

// User account model
const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    minlength: 3,
    maxlength: 24,
    match: /^[a-z0-9_]+$/
  },
  passwordHash: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ["user", "admin"],
    default: "user"
  },
  fcmTokens: [
        {
            token: {
                type: String,
                required: true
            },
            platform: {
                type: String,
                default: "android"
            }
        }
    ]
}, { timestamps: true });

const User = mongoose.model("User", userSchema);

//MyTest
import crypto from "crypto";

const invitationSchema = new mongoose.Schema({
  invitedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true
  },
  phone: {
    type: String,
    required: true,
    trim: true,
    maxlength: 30
  },
  tokenHash: {
    type: String,
    required: true,
    unique: true
  },
  expiresAt: {
    type: Date,
    required: true,
    index: { expires: 0 }
  }
}, { timestamps: true });

const Invitation = mongoose.model(
  "Invitation",
  invitationSchema
);

const memberSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    role: {
      type: String,
      enum: ["admin", "member"],
      default: "member",
    },

    joinedAt: {
      type: Date,
      default: Date.now,
    },

    lastReadAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const groupSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    members: {
      type: [memberSchema],
      validate: {
        validator: function (members) {
          const ids = members.map((m) => m.user.toString());
          return ids.length === new Set(ids).size;
        },
        message: "Duplicate group members are not allowed",
      },
    },

    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },

    lastMessageAt: {
      type: Date,
      default: null,
    },

    settings: {
      onlyAdminsCanSend: {
        type: Boolean,
        default: false,
      },

      onlyAdminsCanAddMembers: {
        type: Boolean,
        default: false,
      },
    },

    isActive: {
      type: Boolean,
      default: true,
    },
	recentMessages: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
  ],
  },
  { timestamps: true }
);

// Find groups belonging to a user
groupSchema.index({ "members.user": 1, updatedAt: -1 });

const groupsModel = mongoose.model("Group", groupSchema);



const messageSchema = new mongoose.Schema(
  {
    conversationType: {
      type: String,
      enum: ["private", "group"],
      required: true,
    },
	senderUsername: {
		type: String,
		ref: "User",
		required: true,
	},
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Group",
      default: null,
    },

    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    content: {
      type: String,
      default: "",
    },

    messageType: {
      type: String,
      enum: ["text", "image", "video", "audio", "file"],
      default: "text",
    },

    attachments: [
      {
        url: String,
        fileName: String,
        fileSize: Number,
        mimeType: String,
      },
    ],

    readBy: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
        readAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    deliveredTo: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },

    isEdited: {
      type: Boolean,
      default: false,
    },

    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Fetch messages in chronological order efficiently
messageSchema.index({ groupId: 1, createdAt: -1 });

const messageModel = mongoose.model("Message", messageSchema);


// Persistent MongoDB session store
const sessionMiddleware = session({
  name: "chatapp.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    mongoUrl: process.env.MONGODB_URI,
    collectionName: "sessions",
    ttl: 7 * 24 * 60 * 60
  }),
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
});

app.use(sessionMiddleware);


// Share the Express session with Socket.IO.
// Requires Socket.IO 4.6 or later.
io.engine.use(sessionMiddleware);



function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({
      error: "Please log in"
    });
  }
  next();
}
async function verifyAdmin(req, res, next) {
	try {
		if (!req.session.user) {
			return res.status(401).json({
			  error: "Please log in"
			});
		}
		const user = await User.findById(req.session.user.id).select("-password");
		if (!user) {
		  return res.status(401).json({
			success: false,
			message: "User not found"
		  });
		}
		if (user.role !== "admin") {
		  return res.status(403).json({
			success: false,
			message: "Admin access only"
		  });
		}
		req.user = user;
		next();
	}catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Authorization failed"
    });
  }
  
}
// -------- FIREBASE NOTIFICATION START-------------

// --------    DeviceToken JS part   START----------
const deviceTokenSchema = new mongoose.Schema({

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true
    },

    token: {
        type: String,
        required: true,
        unique: true
    },

    platform: {
        type: String,
        default: "android"
    }

}, {
    timestamps: true
});

const DeviceToken = mongoose.model("DeviceToken", deviceTokenSchema);
// --------    DeviceToken JS part   END----------


// --------    Firebase JS part   START----------
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import fs from "fs";


	const serviceAccountJson = JSON.parse(fs.readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_JSON, "utf8"));


// Avoid initializing Firebase more than once
const firebaseApp = getApps().length 
	? getApps()[0] 
	: initializeApp({ 
		credential: cert(serviceAccountJson)
    });

// Initialize Firebase Cloud Messaging
const messaging = getMessaging(firebaseApp);
console.log("Firebase initialized:", firebaseApp.name);
console.log("FCM is ready.");


// --------    NotificationService JS part   START------------

async function sendMessageNotification({
    receiverId,
	notificationType,
    senderName,
    message,
    chatId
}) {
	//console.log("Inside sendMessageNotification-->");
	//console.log("receiverId-->", receiverId);
	//console.log("senderName-->", senderName);
	//console.log("message-->", message);
	//console.log("chatId-->", chatId);
	//console.log("notificationType-->", notificationType);
    try {
		let devices = [];
		if(notificationType == 'group'){
			const group = await groupsModel.findById(receiverId);
			if (!group) {
			  throw new Error("Group not found");
			}
			// Extract member user IDs
			const memberIds = group.members.map(member => member.user);
			// Fetch all device tokens for group members
			devices = await DeviceToken.find({
			  userId: { $in: memberIds },
			  token: { $exists: true, $ne: "" }
			});
			//console.log(devices);
		}else{	
			devices = await DeviceToken.find({
				userId: receiverId,
				platform: "android"
			}).lean();
		}
		
			if (!devices.length) {
				return;
			}
        const tokens = devices.map(device => device.token);
		
        // Firebase multicast requests support up to 500 tokens.
        for (let i = 0; i < tokens.length; i += 500) {

            const batch = tokens.slice(i, i + 500);

            const responses = await Promise.allSettled(
                batch.map(token =>
                    messaging.send({
                        token,

                        data: {
                            senderName: String(senderName),
                            message: String(message).slice(0, 1000),
                            chatId: String(chatId),
							type: notificationType
                        },

                        android: {
                            priority: "high",
                            ttl: 60 * 60 * 1000
                        }
                    })
                )
            );

            const invalidTokens = [];

            responses.forEach((result, index) => {

                if (
                    result.status === "rejected" &&
                    (
                        result.reason?.code ===
                            "messaging/registration-token-not-registered" ||
                        result.reason?.code ===
                            "messaging/invalid-registration-token"
                    )
                ) {
                    invalidTokens.push(batch[index]);
                }
            });

            if (invalidTokens.length) {
                await DeviceToken.deleteMany({
                    token: { $in: invalidTokens }
                });
            }
        }

    } catch (error) {

        console.error("Notification error:", error);
    }
}
// --------    NotificationService JS part   END------------

const router = express.Router();
const turnCredentialSchema = new mongoose.Schema({
    apiKey: {
        type: String,
        required: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    expiresAt: {
        type: Date,
        required: true
    }
});

const TurnCredential = mongoose.model(
    "TurnCredential",
    turnCredentialSchema
);
app.post("/create-turn-credential", async (req, res) => {
    try {
        console.log("Create credentials started");

        const EXPIRY_SECONDS = 86400;

        // Find existing valid credentials
        let credential = await TurnCredential.findOne({
            expiresAt: {
                $gt: new Date(Date.now() + 5 * 60 * 1000)
            }
        }).sort({ createdAt: -1 });

        // Reuse existing credentials
        if (credential) {
            console.log("Using existing TURN credentials");

            return res.json({
                success: true,
                reused: true
            });
        }

        const domain = process.env.METERED_DOMAIN;
        const secretKey = process.env.METERED_API_KEY;

        if (!domain || !secretKey) {
            return res.status(500).json({
                success: false,
                message: "Metered configuration missing"
            });
        }

        console.log("Creating new Metered credentials");

        const response = await fetch(
            `${domain}/api/v1/turn/credential?secretKey=${encodeURIComponent(secretKey)}`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    expiryInSeconds: EXPIRY_SECONDS,
                    label: "nodejs-chat-app"
                })
            }
        );

        const responseText = await response.text();

        if (!response.ok) {
            console.error("Metered error:", responseText);

            return res.status(response.status).json({
                success: false,
                message: "Failed to create TURN credentials"
            });
        }

        const data = JSON.parse(responseText);

        if (!data.apiKey) {
            throw new Error("Metered API key missing");
        }

        credential = await TurnCredential.create({
            apiKey: data.apiKey,
            expiresAt: new Date(
                Date.now() + EXPIRY_SECONDS * 1000
            )
        });

        console.log("New TURN credentials saved");

        return res.json({
            success: true,
            reused: false
        });

    } catch (error) {
        console.error("TURN credential error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
});

app.get("/ice-servers", async (req, res) => {

    console.log("Loading ICE servers");

    try {
        const domain = process.env.METERED_DOMAIN;

        // Find valid stored credentials
        const credential = await TurnCredential.findOne({
            expiresAt: {
                $gt: new Date(Date.now() + 5 * 60 * 1000)
            }
        }).sort({ createdAt: -1 });

        if (!credential) {
            return res.status(503).json({
                success: false,
                message: "TURN credentials missing or expired"
            });
        }

        if (!domain) {
            return res.status(500).json({
                message: "Metered domain missing"
            });
        }

        const response = await fetch(
            `${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(credential.apiKey)}`
        );

        const responseText = await response.text();

        console.log("Metered HTTP Status:", response.status);

        if (!response.ok) {
            console.error("Metered response:", responseText);

            return res.status(502).json({
                success: false,
                message: "Failed to retrieve ICE servers"
            });
        }

        const data = JSON.parse(responseText);

        const iceServers = Array.isArray(data)
            ? data
            : data.iceServers;

        if (!Array.isArray(iceServers) || iceServers.length === 0) {
            throw new Error("Invalid ICE server configuration");
        }

        return res.json({
            success: true,
            iceServers
        });

    } catch (error) {
        console.error("ICE server error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load ICE servers"
        });
    }
});


/*
app.post("/create-turn-credential", async (req, res) => {
    try {
        const domain = process.env.METERED_DOMAIN;
        const secretKey = process.env.METERED_API_KEY;
		console.log('Inside metered API');
        if (!domain || !secretKey) {
            return res.status(500).json({
                message: "Metered configuration missing"
            });
        }

        const response = await fetch(
            `${domain}/api/v1/turn/credential?secretKey=${encodeURIComponent(secretKey)}`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    expiryInSeconds: 86400,
                    label: "nodejs-chat-app"
                })
            }
        );

        const data = await response.json();
		console.log('Response from metered server,', data);
        if (!response.ok) {
            console.error("Metered error:", data);

            return res.status(response.status).json({
                message: "Failed to create TURN credential",
                details: data
            });
        }

        return res.json({
            success: true,
            username: data.username,
            password: data.password,
            apiKey: data.apiKey
        });

    } catch (error) {
        console.error("TURN credential error:", error);

        return res.status(500).json({
            message: "Internal server error"
        });
    }
});


app.get("/ice-servers", async (req, res) => {
    try {
        const domain = process.env.METERED_DOMAIN;

        // Retrieve the stored API key for your active credential.
        // Do not create a new credential on every call.
        const apiKey = process.env.METERED_TURN_API_KEY;

        if (!domain  || !apiKey) {
            return res.status(503).json({
                message: "TURN credential is not configured"
            });
        }

        const response = await fetch(
            `${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`
        );

        //const data = await response.json();
		const responseText = await response.text();
		console.log("Metered HTTP Status:", response.status);
        console.log("Metered Response:", responseText);
        if (!response.ok) {
            return res.status(response.status).json(data);
        }
		const data = JSON.parse(responseText);

        console.log("Metered ICE configuration:", data);

        return res.json({
            iceServers: Array.isArray(data) ? data : data.iceServers
        });

    } catch (error) {
        console.error("ICE server error:", error);

        return res.status(500).json({
            message: "Unable to load ICE servers"
        });
    }
});

*/
app.post("/api/devices/register", async (req, res) => {

    try {
		// Verify Express session
		//console.log("Cookie received:", !!req.headers.cookie);
		//console.log("Session ID:", req.sessionID);
		//console.log("Session:", req.session);
		//console.log("User ID:", req.session?.userId);
		//console.log("Inside device registration api, ", req.session.userId);
        if (!req.session || !req.session.userId) {
            return res.status(401).json({
                success: false,
                message: "Not authenticated"
            });
        }
        const { token, platform } = req.body;
		if(token == "234456789"){//-- Testing
			return;
		}
        if (!token) {
            return res.status(400).json({
                success: false,
                message: "FCM token required"
            });
        }
		const userId = req.session.userId;
		
        const savedDevice = await DeviceToken.findOneAndUpdate(
            { token },
            {
                userId: userId,
                token,
                platform: platform || "android"
            },
            {
                upsert: true,
                new: true,
				runValidators: true
            }
        );
		console.log("Device saved:", savedDevice._id);
		/*await User.updateOne(
            { _id: userId },
            {
                $addToSet: {
                    fcmTokens: {
                        token,
                        platform
                    }
                }
            }
        );*/
		
        return res.json({
            success: true,
			isSucessful: true,
            message: "Device registered successfully"
        });

    } catch (error) {

        console.error("Device registration error:", error);

        return res.status(500).json({
            success: false,
            message: "Device registration failed"
        });
    }
});

// -------- FIREBASE NOTIFICATION END-------------

//MyTest
app.post("/api/createGroups", verifyAdmin, async(req, res, next) => {
try{
	const { name, members = [] } = req.body;
	const userId = req.session.user.id;
	
	const uniqueMembers = [...new Set([userId.toString(), ...members.map(String)])];
	const group = await groupsModel.create({
      name,
      createdBy: userId,

      members: uniqueMembers.map((id) => ({
        user: id,
        role:
          id === userId.toString()
            ? "admin"
            : "member",
      })),
	});
	
	res.status(201).json({
      success: true,
	  message: "Room created successfully!",
	  group_id: group._id
    });

}catch(error){
	res.status(500).json({
      success: false,
      message: error.message,
    });
}
});
app.post("/api/sendMessageToContact/:contactId", requireLogin, async(req, res, next) => {
	try{
		console.log('reached server');
		const userId = req.session.user.id;
	
		if (!mongoose.isValidObjectId(userId)) {
		  return res.status(401).json({
			error: "Please log in again"
		  });
		}
		const { content, messageType, replyTo, conversationType, userName} = req.body; 
		const { contactId } = req.params;
		
		//---
		const user = await User.findOne({
			_id: contactId
		});
		if(!user) {
			return res.status(403).json({
			success: false,
			message: "User not found or access denied"
		});
		console.log('No user found with id', contactId);
		}
		const message = await messageModel.create({
			groupId: null,
			sender: userId,
			senderUsername: userName,
			content,
			messageType: messageType || "text",
			replyTo: replyTo || null,
			conversationType: conversationType || "private"
		});
		
		await sendMessageNotification({
			receiverId: replyTo,
			senderName: message.senderUsername,
			message: message.content,
			chatId: message.id
		});
		// Update latest message reference

		// Update contact with latest 5 messages---Need to be developed
		/*await groupsModel.findByIdAndUpdate(groupId, {
		  $push: {
			recentMessages: {
			  $each: [message._id],
			  $slice: -5,
			},
		  },
		  $set: {
			lastMessage: message._id,
			lastMessageAt: message.createdAt
		}
		});
		*/
		
		res.status(201).json({
		success: true,
		message,
		});
		console.log('Success-->', message);
	}catch(error){
		console.log('ERROR-->', error);
		res.status(500).json({
		success: false,
		message: error.message,
		});
	}
});

app.post("/api/sendMessage/:groupId", requireLogin, async(req, res, next) => {
	try{
		const userId = req.session.user.id;
	
		if (!mongoose.isValidObjectId(userId)) {
		  return res.status(401).json({
			error: "Please log in again"
		  });
		}
		const { content, messageType, replyTo, conversationType, userName} = req.body; 
		const { groupId } = req.params;
		const group = await groupsModel.findOne({
			_id: groupId,
			isActive: true,
			"members.user": userId
		});
		if (!group) {
			return res.status(403).json({
			success: false,
			message: "Group not found or access denied"
			});
		}
		const member = group.members.find(
		(m) => m.user.toString() === userId.toString());

		if(member.role != 'admin' && group.settings.onlyAdminsCanSend ){
			return res.status(403).json({
				success: false,
				message: "Only admin can send message"
			});
		}
		const message = await messageModel.create({
			groupId: groupId,
			sender: userId,
			senderUsername: userName,
			content,
			messageType: messageType || "text",
			replyTo: replyTo || null,
			conversationType: conversationType || "group"
		});
		// Update latest message reference
		await sendMessageNotification({
			receiverId: groupId,
			notificationType: "group",
			senderName: message.senderUsername,
			message: message.content,
			chatId: message.id
		});
		// Update group with latest 5 messages
		await groupsModel.findByIdAndUpdate(groupId, {
		  $push: {
			recentMessages: {
			  $each: [message._id],
			  $slice: -5,
			},
		  },
		  $set: {
			lastMessage: message._id,
			lastMessageAt: message.createdAt
		}
		});
		
		
		res.status(201).json({
		success: true,
		message,
		});
	}catch(error){
		res.status(500).json({
		success: false,
		message: error.message,
		});
	}
});
app.get("/api/contact/:contactId/getMessages", requireLogin, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const { contactId } = req.params;

        if (!mongoose.isValidObjectId(userId) ||
            !mongoose.isValidObjectId(contactId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid ID"
            });
        }
		// Find latest 5 messages from this user in this group
		const lastFive = await messageModel.find({
			sender: userId
		})
		.sort({ createdAt: -1 })
		.limit(5)
		.select("_id")
		.lean();

		// Get IDs to keep
		const keepIds = lastFive.map(msg => msg._id);

		// Delete older messages from this user in this group
		await messageModel.deleteMany({
			sender: userId,
			_id: { $nin: keepIds }
		});
		
       const group = await messageModel.find({
			conversationType: "private",
			sender: { $in: [
				new mongoose.Types.ObjectId(userId),
				new mongoose.Types.ObjectId(contactId)
				]
			},
			replyTo: { $in: [
				new mongoose.Types.ObjectId(userId), 
				new mongoose.Types.ObjectId(contactId)
				] 
			}
		}).sort({ timestamp: 1 });
		
		console.log('userId is , ', userId);
		console.log('contactId is , ', contactId);

        if (!group) {
            return res.status(403).json({
                success: false,
                message: "Conversations not found or access denied"
            });
        }
		//console.log('inside fetch contact mesg-->');
		console.log(group.content);
        return res.status(200).json({
            success: true,
            messages: group
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});
app.get("/api/group/:groupId/getMessages", requireLogin, async (req, res) => {
    try {
        const userId = req.session.user.id;
        const { groupId } = req.params;

        if (!mongoose.isValidObjectId(userId) ||
            !mongoose.isValidObjectId(groupId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid ID"
            });
        }
		
        const group = await groupsModel.findOne({
            _id: groupId,
            isActive: true,
            "members.user": userId
        }).populate({
            path: "recentMessages",
            populate: [
                {
                    path: "sender",
                    select: "username profilePic"
                },
                {
                    path: "replyTo"
                }
            ]
        });

        if (!group) {
            return res.status(403).json({
                success: false,
                message: "Group not found or access denied"
            });
        }

        return res.status(200).json({
            success: true,
            messages: group.recentMessages
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});
app.get("/api/getMyGroups", requireLogin, async(req, res, next) => {
	const userId = req.session.user.id;
	
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        error: "Please log in again"
      });
    }
	try{
		const groups = await groupsModel.find({
		"members.user" : userId}).select("_id name createdBy members");
		res.status(200).json({
			success: true,
			groups
		});

	}catch(error){
		res.status(500).json({
		success: false,
		message: error.message,
    });
	}
});
app.post("/api/addGroupMembers", verifyAdmin, async(req, res, next) => {
try{
	const { groupId, memberIds = [] } = req.body;
	const userId = req.session.user.id;
	if (!groupId || !Array.isArray(memberIds)) {
            return res.status(400).json({
                success: false,
                message: "Invalid group or member IDs"
            });
        }

	const group = await groupsModel.findById(groupId);
	if (!group) {
            return res.status(404).json({
                success: false,
                message: "Group not found"
            });
        }
	// Verify that selected users exist
	const validUsers = await User.find({
		_id: { $in: memberIds }
	}).select("_id");
	
	const existingMembers = new Set(
            group.members.map(m => m.user.toString())
        );

	// Add only new members
    const newMembers = validUsers.filter(
            user => !existingMembers.has(user._id.toString())
        );
	newMembers.forEach(user => {
            group.members.push({
                user: user._id,
                role: "member"
            });
        });
	await group.save();

	
	res.status(201).json({
      success: true,
	  message: `${newMembers.length} member(s) added successfully`,
	  members: group.members
    });
}catch(error){
	res.status(500).json({
      success: false,
      message: error.message,
    });
}
});
app.post("/api/invitations", requireLogin, async (req, res, next) => {
  try {
	console.log('Inside invitation API');
    if (!APP_BASE_URL) {
      return res.status(500).json({
        error: "APP_BASE_URL is not configured"
      });
    }

    const userId = req.session.user.id;
    const phone = String(req.body?.phone || "").trim();
	console.log('Phone number is,', phone);
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        error: "Please log in again"
      });
    }

    if (!/^\+?[0-9().\-\s]{7,25}$/.test(phone)) {
      return res.status(400).json({
        error: "Invalid phone number"
      });
    }

    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const expiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    );

    await Invitation.create({
      invitedBy: userId,
      phone,
      tokenHash,
      expiresAt
    });
	console.log('Inside invitation API');
    const inviteUrl =
      `${APP_BASE_URL.replace(/\/+$/, "")}/invite/${token}`;

    res.status(201).json({
      success: true,
      inviteUrl,
      expiresAt
    });
  } catch (err) {
    next(err);
  }
});
import path from "path";
// Public web page opened from an SMS invitation
app.get("/invite/:token", (req, res) => {
	console.log('Inside invitation API from openSms');
  res.sendFile(
    path.join(__dirname, "public", "invite.html")
  );
});
// Validate a public invitation link
app.get("/api/invitations/:token", async (req, res, next) => {
	console.log('Inside invitation validation API when user clicks on link');
  try {
    const token = req.params.token;

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({
        valid: false,
        error: "Invalid invitation link"
      });
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const invitation = await Invitation.findOne({
      tokenHash,
      expiresAt: { $gt: new Date() }
    }).lean();

    if (!invitation) {
      return res.status(404).json({
        valid: false,
        error: "This invitation has expired or is invalid."
      });
    }

    const inviter = await User.findById(invitation.invitedBy)
      .select("username")
      .lean();

    return res.json({
      valid: true,
      inviterUsername: inviter?.username || null
    });
  } catch (err) {
    next(err);
  }
});

function validUsername(username) {
  return typeof username === "string" &&
    /^[a-zA-Z0-9_]{3,24}$/.test(username);
}

function validPassword(password) {
  return typeof password === "string" &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72;
}

// Create account and log the user in
app.post("/api/register", async (req, res, next) => {
  try {
    const { username, password } = req.body || {};

    if (!validUsername(username)) {
      return res.status(400).json({
        error: "Username must be 3-24 letters, numbers, or underscores"
      });
    }

    if (!validPassword(password)) {
      return res.status(400).json({
        error: "Password must be at least 8 characters"
      });
    }

    const normalizedUsername = username.toLowerCase();

    const existing = await User.findOne({
      username: normalizedUsername
    });

    if (existing) {
      return res.status(409).json({
        error: "Username is already taken"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    let user;

    try {
      user = await User.create({
        username: normalizedUsername,
        passwordHash
      });
    } catch (err) {
      // The unique database index handles concurrent registrations.
      if (err.code === 11000) {
        return res.status(409).json({
          error: "Username is already taken"
        });
      }
      throw err;
    }

	req.session.user = {
	  id: user._id.toString(),
	  username: user.username
	};
	
	req.session.userId = user._id;//Added to fix undefined userId issue android register
	req.session.save((saveErr) => {
	  if (saveErr) return next(saveErr);



	  res.json({
		username: user.username
	  });
	});
	//TEMP END------>
  } catch (err) {
    next(err);
  }
});

// Log in
app.post("/api/login", async (req, res, next) => {
  try {
    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      username.length > 24 ||
      password.length > 72
    ) {
      return res.status(400).json({
        error: "Invalid username or password"
      });
    }

    const user = await User.findOne({
      username: username.toLowerCase()
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        error: "Invalid username or password"
      });
    }

    req.session.regenerate((err) => {
      if (err) return next(err);
	  
	req.session.userId = user._id;//Added to fix undefined userId issue android register
      req.session.user = {
        id: user._id.toString(),
        username: user.username
      };	
      req.session.save((saveErr) => {
        if (saveErr) {
			console.error("SESSION SAVE FAILED:", saveErr);
			return next(saveErr);
		}
        res.json({
          username: user.username
        });
      });
    });
  } catch (err) {
    next(err);
  }
});

// Restore login after a page/app restart
app.get("/api/me", requireLogin, (req, res) => {
  res.json({
    username: req.session.user.username
  });
});

// Log out and invalidate the session
app.post("/api/logout", requireLogin, (req, res, next) => {
  const sessionId = req.sessionID;

  req.session.destroy((err) => {
    if (err) return next(err);

    res.clearCookie("chatapp.sid", {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/"
    });

    // Disconnect sockets using the revoked session.
    for (const socket of io.sockets.sockets.values()) {
      if (socket.request.sessionID === sessionId) {
        socket.disconnect(true);
      }
    }

    res.json({ ok: true });
  });
});
//verify admin endpoint for frontend
app.get("/api/checkadmin", verifyAdmin, (req, res) => {
  res.status(200).json({
    success: true,
    isAdmin: true
  });
});
//// GET all users
app.get("/api/getallusers", requireLogin, async (req, res) => {
  try {
    const users = await User.find()
      .select("-password -__v")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      users
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch users"
    });
  }
});
// DELETE selected users
app.delete("/bulkdelete", verifyAdmin, async (req, res) => {
  try {
    const { userIds } = req.body;

    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please select users to delete"
      });
    }

    const result = await User.deleteMany({
      _id: { $in: userIds }
    });

    res.status(200).json({
      success: true,
      deletedCount: result.deletedCount,
      message: `${result.deletedCount} users deleted successfully`
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete users"
    });
  }
});
// DELETE single user
app.delete("/users/:id", verifyAdmin, async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    res.status(200).json({
      success: true,
      message: "User deleted successfully"
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete user"
    });
  }
});
// DELETE single group
app.delete("/groups/:id", verifyAdmin, async (req, res) => {
  try {
	const groupId = req.params.id;
	// Delete all messages belonging to this group
	await messageModel.deleteMany({
		groupId: groupId,
		conversationType: "group"
	});


    const deletedGroup = await groupsModel.findByIdAndDelete(groupId);
	
    if (!deletedGroup) {
      return res.status(404).json({
        success: false,
        message: "Group not found"
      });
    }
	
    res.status(200).json({
      success: true,
      message: "Group and all its messages deleted successfully"
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete Group"
    });
  }
});
// Authenticate every new Socket.IO connection

io.use((socket, next) => {
  const req = socket.request;
  const user = req.session?.user;

  if (!user?.id || !user?.username) {
    return next(new Error("Authentication required"));
  }

  socket.data.user = user;
  next();
});
//TEMp END-------------->
const rooms = new Set(['general', 'random']);
const usersInRooms = new Map();
const typingUsers = new Map();
	// One active socket per user in this basic implementation.
	const onlineUsers = new Map();

	// Active call records in this server process.
	const activeCalls = new Map();
io.on("connection", (socket) => {
	
	// Remove a socket from a room and its tracking collections
    function cleanupRoom(room) {

        const users = usersInRooms.get(room);
        const typing = typingUsers.get(room);

        users?.delete(socket.id);
        typing?.delete(socket.id);

        socket.leave(room);

        if (users && users.size === 0) {
            usersInRooms.delete(room);
            typingUsers.delete(room);
        } else {
            updateUserList(room);
            io.to(room).emit(
                "typing users",
                getTypingUsers(room)
            );
        }

        socket.emit("left room", room);
    }
	
	function getTypingUsers(room) {
        const users = usersInRooms.get(room);
        const typing = typingUsers.get(room);

        if (!users || !typing) return [];

        return Array.from(typing)
            .map(id => users.get(id)?.username)
            .filter(Boolean);
    }
	
	// Join a room ---      Start
	socket.on('join room', (room) => {
		
		// Leave all rooms except the default one
		socket.rooms.forEach(r => {
			if (r !== socket.id) {
				cleanupRoom(r);
			}
		});

		// Initialize user data for the room
		if (!usersInRooms.has(room)) {
			usersInRooms.set(room, new Map());
			typingUsers.set(room, new Set());
		}
		
		// Join the new room
		socket.join(room);
		// Add user to room
		usersInRooms.get(room).set(socket.id, {
			username: socket.data.user.username,
			id: socket.id
		});
		socket.emit('joined room', room);
		
		// Notify others in the room
		socket.to(room).emit('room message', {
			username: 'System',
			message: `${socket.data.user.username} has joined the room`,
			timestamp: new Date().toISOString()
		});

		// Send updated user list to room
		updateUserList(room);
	});
	// Join a room ---      End
	
	
	// Handle room creation
	socket.on('create room', (roomName) => {
		if (!rooms.has(roomName)) {
			rooms.add(roomName);
			io.emit('room created', roomName);
		}
	});
	
	//JOIN NEW CONTACT SOCKET  ---- Start

	socket.on('join private chat', (receiverId) => {
		const senderId = socket.data.user.id;

		if (!receiverId || receiverId === senderId) {
			return;
		}
		
		// Generate a consistent room ID for both users
		const room = [senderId, receiverId].sort().join('_');
		
		// Join the new room
		socket.join(room);
		// Verify sender has joined this private room
		if (!socket.rooms.has(room)) {
			return;
		}

		// Notify other contact
		socket.to(room).emit('join private chat', {
			room,
			receiverId,
			message: `${socket.data.user.username} has joined the room`,
			timestamp: new Date().toISOString()
		});
	});
	
	//JOIN NEW CONTACT SOCKET  ---- End
	// Modify message handler // Real-time chat message
	socket.on('private message', (data) => {
		const messageType = String(data.conversationType);
		const replyTo = String(data.replyTo);
		console.log('Inside server side chat message section');
		
		console.log('messageType-->', messageType);
		const senderId = socket.data.user.id;

		if (!replyTo || replyTo === senderId) {
			return;
		}
		
		// Generate a consistent room ID for both users
		const room = [senderId, replyTo].sort().join('_');
		
		if(messageType == 'private'){
			if (!replyTo) {
				console.log('Private chat recipient room is missing');
				return;
			}
			
			io.to(room).emit('private message', {
			username: socket.data.user.username,
			message: data.message,
			timestamp: new Date().toISOString(),
			senderId: String(socket.data.user?.id),
			replyTo: data.replyTo
			});
			console.log('Private message emitted to:', replyTo);
		}
	});
	
	// Modify message handler // Real-time chat message
	socket.on('chat message', (data) => {
		const room = String(data.room);
		const messageType = String(data.conversationType);
		//const replyTo = String(data.replyTo);
		console.log('Inside server side chat message section');

		if(messageType == 'group'){
			if (!room || !socket.rooms.has(room)) {
				console.log('User is not joined to the group room');
				return;
			}
			io.to(room).emit('chat message', {
				username: socket.data.user.username,
				message: data.message,
				timestamp: new Date().toISOString(),
				room: room,
				senderId: String(socket.data.user?.id)
			});
			console.log('Group message emitted to:', room);
		}
	});

	// Handle typing status
	socket.on('typing', (isTyping) => {
		const room = Array.from(socket.rooms).find(r => r !== socket.id);
		if (!room) return;
		
		if (!typingUsers.has(room)) {
            typingUsers.set(room, new Set());
        }
		
		if (isTyping) {
			typingUsers.get(room).add(socket.id);
		} else {
			typingUsers.get(room).delete(socket.id);
		}

		io.to(room).emit('typing users', getTypingUsers(room));
	});

	// Handle disconnection
	/*socket.on('disconnect', () => {
		
		// Remove user from all rooms
		Array.from(usersInRooms.entries()).forEach((room) => {
			if (usersInRooms.get(room)?.has(socket.id)) {
				cleanupRoom(room);
				updateUserList(room);
			}
		});
		
	});*/
	/*function updateUserList(room) {
		const users = Array.from(usersInRooms.get(room)?.values() || []);
		io.to(room).emit('user list', {
			room: room,
			users: users.map(u => ({
				username: u.username,
				isTyping: typingUsers.get(room)?.has(u.username) || false
			}))
		});
	}*/
	function updateUserList(room) {

		const roomUsers = usersInRooms.get(room);

		const users = roomUsers
			? Array.from(roomUsers.entries()).map(([socketId, user]) => ({
				username: user.username,
				userId: user.userId || user.id,
				isTyping: typingUsers.get(room)?.has(socketId) || false
			}))
			: [];

		io.to(room).emit("user list", {
			room: room,
			users: users
		});
	}
	
	
	//------------- TEST ----------------

	const userId = socket.data.user.id;
	//console.log(socket);
	if (!userId) {
            console.error("Socket connected without authenticated user");
            //socket.disconnect(true);
            return;
        }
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
		console.log('Inside call:initiate-->');
      try {
        const { receiverId } = data || {};//,conversationId
		onlineUsers.set(receiverId, socket.id);
        if (//!conversationId ||
          !receiverId || 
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
          //conversation: conversationId,
          status: "ringing"
        });

        const callId = call._id.toString();

        activeCalls.set(callId, {
          callId,
          caller: userId,
          receiver: receiverId,
          //conversationId,
          status: "ringing"
        });
		
		console.log('activeCalls initiate-->', activeCalls);
        emitToUser(receiverId, "call:incoming", {
          callId,
          callerId: userId,
          //conversationId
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
		console.log('activeCalls accept-->', activeCalls);
        const call = activeCalls.get(callId);
		console.log('call.receiver->', call.receiver);
		console.log(call);
		console.log('userId->', userId);
		console.log('call.status->', call.status);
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
	// Handle disconnection
	socket.on('disconnect', () => {
		if (onlineUsers.get(userId) === socket.id) {
        onlineUsers.delete(userId);
      }
		// Remove user from all rooms
		Array.from(usersInRooms.entries()).forEach((room) => {
			if (usersInRooms.get(room)?.has(socket.id)) {
				cleanupRoom(room);
				updateUserList(room);
			}
		});
		
	});
	
});

// Generic error handler; don't expose internal details to clients.
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);

  res.status(500).json({
    error: "Server error"
  });
});
app.use("/api/calls", callRoutes);
console.log("Call routes registered");

async function start() {
	try {
    await mongoose.connect(process.env.MONGODB_URI, {
     serverSelectionTimeoutMS : 15000,
    });

    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    process.exitCode = 1;
  }

  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error("Server startup failed:", err.message);
  process.exit(1);
});


//New cloudinary and multer
const uploadToCloudinary = (file) => {
	console.log("Cloudinary Config:", {
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key_exists: !!process.env.CLOUDINARY_API_KEY,
    api_secret_exists: !!process.env.CLOUDINARY_API_SECRET
});
console.log("Cloudinary configured:", {
    cloud_name: cloudinary.config().cloud_name,
    api_key_exists: !!cloudinary.config().api_key,
    api_secret_exists: !!cloudinary.config().api_secret
});
  return new Promise((resolve, reject) => {
	console.log("Cloudinary upload started");
	//console.log("Buffer size:", buffer.length);
    const publicId =
      Date.now() + '-' +
      file.originalname.replace(/[^a-zA-Z0-9.]/g, '_');

    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'chat_uploads',
        resource_type: 'auto',
        public_id: publicId
      },
      (error, result) => {
        if (error) {
			console.error("Cloudinary upload failed:", error);
			return reject(error);
        }
		console.log("Cloudinary upload completed:", result.secure_url);
		console.log(result);
        resolve(result);
      }
    );
	stream.on("error", error => {
		console.error("Upload stream error:", error);
		reject(error);
    });
	
    stream.end(file.buffer);
  });
};

app.post('/api/upload', requireLogin, (req, res) => {

    upload.single('file')(req, res, async (err) => {

      if (err) {
        console.error('Multer upload error:', err);

        return res.status(400).json({
          success: false,
          error: err.message || 'Upload failed'
        });
      }

      try {
        if (!req.file) {
          return res.status(400).json({
            success: false,
            error: 'No file uploaded'
          });
        }
		console.log('Inside cloudinary upload');
        // Upload file to Cloudinary
        const result = await uploadToCloudinary(req.file);

        console.log('Cloudinary upload successful',result);
        return res.json({
          success: true,
          fileUrl: result.secure_url,
          fileName: req.file.originalname,
          fileType: req.file.mimetype,
          publicId: result.public_id
        });

      } catch (error) {
        console.error('Cloudinary upload error:', error);

        return res.status(500).json({
          success: false,
          error: 'Upload failed'
        });
      }
    });
  }
);
// 4. Retrive file 
app.get(
  '/api/files/:fileId',
  requireLogin,
  async (req, res) => {
    try {
      const file = await File.findById(req.params.fileId);

      if (!file) {
        return res.status(404).json({
          error: 'File not found'
        });
      }

      // Replace this with your actual conversation membership check.
      const conversation = await Conversation.findOne({
        _id: file.conversationId,
        participants: req.session.user._id
      });

      if (!conversation) {
        return res.status(403).json({
          error: 'You are not allowed to access this file'
        });
      }

      // Return the file only after authorization.
      res.json({
        success: true,
        fileName: file.fileName,
        fileType: file.fileType,
        publicId: file.publicId
      });
    } catch (error) {
      res.status(500).json({
        error: 'Unable to retrieve file'
      });
    }
  }
);
//


//module.exports = (io) => {
//export default function registerCallSocket(io) {
//	if (!io) {
//        throw new Error("Socket.IO instance is missing");
//    }
//  io.on("connection", (socket) => {

    

//  });
//};


