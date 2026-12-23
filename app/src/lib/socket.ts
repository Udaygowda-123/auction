"use client";

import { io, type Socket } from "socket.io-client";
import { API_ORIGIN } from "./api";

let socket: Socket | undefined;

/**
 * One shared Socket.IO connection. WebSocket-only, so no sticky sessions are needed when Nginx
 * balances across the two backend instances; the Redis adapter delivers room events from both.
 */
export function getSocket(): Socket {
  if (!socket) socket = io(API_ORIGIN || undefined, { path: "/socket.io", transports: ["websocket"], reconnectionDelayMax: 4_000 });
  return socket;
}
