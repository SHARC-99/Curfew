import { config } from '../config.js';

function parseSender(raw) {
  const str = String(raw || '').trim();
  const match = str.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].trim(), email: match[2].trim() };
  }
  return { name: 'Curfew', email: str };
}

function buildOtpHtml(otpCode) {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 420px; margin: 0 auto; padding: 24px; background: #F5F4F0; border-radius: 18px;">
      <h2 style="margin: 0 0 8px; color: #18181B;">curfew 🌙</h2>
      <p style="color: #52525B; font-size: 14px; line-height: 1.5;">
        Enter this 6-digit code to verify your MUJ email. We never store your email address — only an irreversible hash.
      </p>
      <div style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #5B5BD6; background: #FFFFFF; padding: 16px; border-radius: 14px; text-align: center; margin: 20px 0; border: 1px solid #E6E3DA;">
        ${otpCode}
      </div>
      <p style="color: #71717A; font-size: 12px; margin: 0;">
        Expires in 10 minutes. Ignore this email if you didn't request a Curfew login.
      </p>
    </div>
  `;
}

export async function sendOtpEmail(toEmail, otpCode) {
  const subject = `${otpCode} is your Curfew campus code`;
  const html = buildOtpHtml(otpCode);

  // 1. Brevo Transactional Email API v3 (300/day free, HTTPS — works without custom domain)
  if (config.brevoApiKey) {
    const sender = parseSender(config.mailFrom);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': config.brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Brevo email send failed: ${errBody}`);
    }
    return { delivered: true, provider: 'brevo', devCode: null };
  }

  // 2. Resend API (when custom domain is configured)
  if (config.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.mailFrom,
        to: [toEmail],
        subject,
        html,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Resend email send failed: ${errBody}`);
    }
    return { delivered: true, provider: 'resend', devCode: null };
  }

  // 3. Dev fallback when no email key is set
  console.log(`\n[Curfew OTP] Email: ${toEmail} -> Code: ${otpCode}\n`);
  return { delivered: false, provider: 'dev', devCode: config.isDev ? otpCode : null };
}
