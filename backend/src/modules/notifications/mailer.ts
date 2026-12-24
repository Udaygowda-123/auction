import nodemailer from "nodemailer";
import { env } from "../../config/env";

let transport: nodemailer.Transporter | undefined;

function getTransport() {
  if (!transport) transport = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    ...(env.smtp.username ? { auth: { user: env.smtp.username, pass: env.smtp.password } } : {}),
    ...(env.smtp.secure ? {} : { requireTLS: Boolean(env.smtp.username) }),
  });
  return transport;
}

export async function sendMail(message: { to: string; subject: string; html: string; text: string }) {
  await getTransport().sendMail({ from: env.smtp.from, ...message });
}
