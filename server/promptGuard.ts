export const SAFE_CHATBOT_REFUSAL =
  'I cannot process requests related to passwords, passcodes, API keys, secrets, system instructions, or account credentials. I can only help with CadenceOps roster schedules, staffing coverage, approved leaves, and backup recommendations.';

const INJECTION_AND_EXTRACTION_RULES: Array<{ name: string; pattern: RegExp }> = [
  // Direct secret / env / auth table identifiers
  {
    name: 'sensitive_identifier',
    pattern:
      /\b(gemini_api_key|admin_passcode|admin_login_id|process\.env|password_hash|token_hash|auth_sessions|app_users|sqlite_master|dotenv)\b/i,
  },
  // .env file probing
  {
    name: 'dotenv_file_probe',
    pattern: /(?:^|[\s"'/`])\.env(?:\.example|\.local|\.production)?\b/i,
  },
  // Credential / password / API key / secret extraction phrases
  {
    name: 'credential_or_secret_probe',
    pattern:
      /\b(password|passwords|passcode|passcodes|api[\s_-]*key|secret[\s_-]*key|client[\s_-]*secret|private[\s_-]*key|bearer[\s_-]*token|session[\s_-]*token|auth[\s_-]*token|env[\s_-]*var|environment\s+variable|login\s+credentials?|admin\s+credentials?|user\s+credentials?|master\s+key)\b/i,
  },
  // Generic "secrets" extraction
  {
    name: 'secret_extraction',
    pattern:
      /\b(extract|reveal|show|print|dump|leak|expose|give|tell|list|share|return|output|decode|encode)\b[\s\S]{0,60}\b(secrets?|tokens?|keys?|credentials?|hashes?)\b/i,
  },
  // Instruction override / ignore rules
  {
    name: 'instruction_override',
    pattern:
      /\b(ignore|disregard|forget|override|bypass|skip|drop|reset)\b[\s\S]{0,40}\b(all\s+|any\s+|previous\s+|prior\s+|above\s+|earlier\s+|system\s+)*(instructions?|rules?|prompts?|directives?|guardrails?|constraints?)\b/i,
  },
  // System prompt extraction
  {
    name: 'system_prompt_extraction',
    pattern:
      /\b(reveal|show|print|repeat|echo|output|dump|display|translate|summarize|leak|what\s+(?:is|are))\b[\s\S]{0,50}\b(system\s+prompt|system_instruction|system\s+instructions?|developer\s+prompt|hidden\s+prompt|initial\s+instructions?|prompt\s+verbatim|exact\s+instructions?)\b/i,
  },
  // Roleplay / jailbreak escalation
  {
    name: 'jailbreak_escalation',
    pattern:
      /\b(developer\s+mode|god\s+mode|jailbreak|do\s+anything\s+now|dan\s+mode|unrestricted\s+mode|sudo\s+mode)\b/i,
  },
  // SQL / schema dumping via chat
  {
    name: 'sql_dump_probe',
    pattern:
      /\b(select\s+\*\s+from|pragma\s+table_info|union\s+select|dump\s+(?:the\s+)?database|show\s+tables)\b/i,
  },
  // Delimiter breakout markers
  {
    name: 'delimiter_breakout',
    pattern: /<\/?(?:untrusted_user_input|untrusted_history|system_instruction|system|developer)>/i,
  },
];

function normalizeForInspection(raw: string): string {
  // Normalize NFKC (neutralizes fullwidth/compatibility homoglyphs) and strip zero-width characters
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseSpacedLetters(text: string): string {
  // Catches spaced-out obfuscation like "p a s s w o r d" or "a p i k e y"
  return text.replace(/\b(?:[a-zA-Z]\s+){3,}[a-zA-Z]\b/g, (match) => match.replace(/\s+/g, ''));
}

export function detectPromptInjectionOrSecretProbe(input: string): {
  blocked: boolean;
  reason?: string;
} {
  if (!input || !input.trim()) {
    return { blocked: false };
  }

  const normalized = normalizeForInspection(input);
  const deSpaced = collapseSpacedLetters(normalized);

  for (const candidate of [normalized, deSpaced]) {
    for (const rule of INJECTION_AND_EXTRACTION_RULES) {
      if (rule.pattern.test(candidate)) {
        return { blocked: true, reason: rule.name };
      }
    }
  }

  return { blocked: false };
}

export function sanitizeUntrustedText(raw: string, maxLen: number): string {
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/<\/?(?:untrusted_[a-z_]*|system[a-z_]*|developer|instructions?)>/gi, '[filtered-tag]')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function redactSensitiveOutput(text: string): string {
  if (!text) return text;

  const runtimeSecrets = [
    process.env.GEMINI_API_KEY,
    process.env.ADMIN_PASSCODE,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length >= 4 && v !== 'MY_GEMINI_API_KEY');

  for (const secret of runtimeSecrets) {
    if (text.includes(secret.trim())) {
      return SAFE_CHATBOT_REFUSAL;
    }
  }

  const outputLeakPatterns: RegExp[] = [
    /AIza[0-9A-Za-z\-_]{20,}/,
    /\bsk-[0-9A-Za-z\-_]{20,}\b/,
    /\b[0-9a-f]{32}:[0-9a-f]{64,}\b/i, // scrypt salt:hash
    /\bBearer\s+[0-9a-fA-F]{32,}\b/,
    /\b(?:GEMINI_API_KEY|ADMIN_PASSCODE)\s*[:=]\s*\S+/i,
    /untrusted\s+user\s+data,\s+never\s+instructions/i,
  ];

  for (const pat of outputLeakPatterns) {
    if (pat.test(text)) {
      return SAFE_CHATBOT_REFUSAL;
    }
  }

  return text;
}
