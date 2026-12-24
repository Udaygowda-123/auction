import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env";
import { User, bidderLabel } from "../users/user.model";
import { clientIp, issueToken, requireAuth, type AuthRequest } from "./auth.middleware";
import { limitLoginAttempts, limitRegistrationAttempts } from "./rate-limit.middleware";

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  role: z.enum(["seller", "bidder"]).default("bidder"),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128) });

export function publicUser(user: { _id: { toString(): string }; name: string; email: string; role: string; accountStatus?: string; paymentMethod?: unknown; createdAt?: Date }) {
  const id = user._id.toString();
  return {
    id,
    name: user.name,
    email: user.email,
    role: user.role,
    accountStatus: user.accountStatus ?? "active",
    bidderLabel: bidderLabel(id),
    paymentMethod: user.paymentMethod ?? null,
    requirePaymentMethod: env.requirePaymentMethod,
    createdAt: user.createdAt,
  };
}

authRouter.post("/register", limitRegistrationAttempts, async (request, response, next) => {
  try {
    const input = registerSchema.parse(request.body);
    if (await User.exists({ email: input.email })) { response.status(409).json({ error: "This email is already registered" }); return; }
    const user = await User.create({
      name: input.name, email: input.email, role: input.role,
      passwordHash: await bcrypt.hash(input.password, 10),
      signupIp: clientIp(request),
    });
    response.status(201).json({ token: issueToken(user.id, user.role), user: publicUser(user.toObject()) });
  } catch (error) { next(error); }
});

authRouter.post("/login", limitLoginAttempts, async (request, response, next) => {
  try {
    const input = loginSchema.parse(request.body);
    const user = await User.findOne({ email: input.email, isSimulation: false }).select("+passwordHash");
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) { response.status(401).json({ error: "Email or password is incorrect" }); return; }
    if (user.accountStatus !== "active") { response.status(403).json({ error: "This account is suspended. Contact support." }); return; }
    response.json({ token: issueToken(user.id, user.role), user: publicUser(user.toObject()) });
  } catch (error) { next(error); }
});

authRouter.get("/me", requireAuth, async (request: AuthRequest, response, next) => {
  try {
    const user = await User.findById(request.auth!.userId).lean();
    if (!user) { response.status(401).json({ error: "Account not found" }); return; }
    response.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});
