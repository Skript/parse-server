// src/Adapters/Email/SMTPAdapter.js

/**
 * @file Кастомный Email-адаптер для отправки почты через любой SMTP-сервер
 *       Использует `nodemailer`
 * @module Adapters/Email/SMTPAdapter
 */

const nodemailer = require('nodemailer');

function timeoutOrDefault(value, fallback) {
  return Number.isInteger(value) && value > 0 && value <= 0x7fffffff ? value : fallback;
}

export class SMTPAdapter {
  constructor(options) {
    if (!options || !options.host || !options.port || !options.auth) {
      throw new Error('SMTPAdapter requires host, port, and auth options');
    }
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure !== false,
      // При 4 попытках c-ares с удвоением таймаута (1 + 2 + 4 + 8 с) ожидание DNS
      // занимает около 15 с, что меньше страховочного таймаута outbox (45 с).
      dnsTimeout: timeoutOrDefault(options.dnsTimeout, 1000),
      connectionTimeout: timeoutOrDefault(options.connectionTimeout, 15000),
      greetingTimeout: timeoutOrDefault(options.greetingTimeout, 15000),
      socketTimeout: timeoutOrDefault(options.socketTimeout, 30000),
      auth: {
        user: options.auth.user,
        pass: options.auth.pass,
      },
    });
    this.from = options.from;
  }

  async sendMail({ to, subject, text, html, from }) {
    const fromAddress = from || this.from;

    const mailOptions = {
      from: fromAddress,
      to: to,
      subject: subject,
      text: text,
      html: html,
    };
    return this.transporter.sendMail(mailOptions);
  }
}

export default SMTPAdapter;
