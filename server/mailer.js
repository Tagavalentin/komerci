import nodemailer from 'nodemailer';

// Envoi d'emails via SMTP (Gmail par défaut). Si SMTP_PASS est vide,
// les emails sont logués dans la console du serveur au lieu d'être envoyés.

const transporter = process.env.SMTP_PASS
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;

export async function sendEmail({ to, subject, html, text }) {
  if (!transporter) {
    console.log('\n========== EMAIL (non envoyé) ==========');
    console.log(`À      : ${to}`);
    console.log(`Sujet  : ${subject}`);
    if (text) console.log(`Texte  : ${text}`);
    if (html) console.log(`HTML   : ${String(html).slice(0, 500)}…`);
    console.log('========================================\n');
    return { sent: false, reason: 'SMTP non configuré (SMTP_PASS vide)' };
  }

  const info = await transporter.sendMail({
    from: `"Komerci" <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
    text,
  });
  console.log(`Email envoyé à ${to} : ${info.messageId}`);
  return { sent: true, messageId: info.messageId };
}
