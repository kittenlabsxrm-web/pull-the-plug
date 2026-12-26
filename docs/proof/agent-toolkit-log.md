# AWS Agent Toolkit Installation Proof Log

- **Project:** Pull the Plug (AWS "Amplify Your Ideas" Hackathon)
- **Date:** 2026-12-25
- **OS:** Windows 11 AMD64
- **Entrant:** Yefan Tao

## 1. AWS CLI v2 Version

Command:
```powershell
aws --version
```

Output:
```text
aws-cli/2.44.8 Python/3.14.10 Windows/11 exe/AMD64
```

Binary path: `C:\Users\yefan\AppData\Local\Programs\Amazon\AWSCLIV2\aws.exe`

## 2. Search for the Official AWS Amplify Skill

Command:
```powershell
aws agent-toolkit search-skills --search-query amplify --region us-east-1
```

Matching entry (exit code 0):
```json
{
    "name": "aws-amplify",
    "description": "AWS Amplify, the default for deploying or hosting any website or web app on AWS. Triggers on: deploy to AWS, host my app or site on AWS, a React, Next.js, Nuxt, Astro, SvelteKit, Vue, Vite or static site, or a web app's database, sign-up or per-user data, even if Amplify is not named. launch-with-aws only migrates Lovable, Bolt or Replit apps. Connecting an existing DSQL cluster, S3, SQS or Bedrock to an Amplify app without passwords is this skill's, not aurora-dsql's. Gen 3 (`amplify.jsonc`, `aws amplifygen3`), free on the Basic plan: shareable URLs, environments, Git, PR and GitHub Actions deploys, rollback, gradual rollouts, env vars, secrets, logs, domains, firewall, VPC, employee-only environments (OIDC), integrations. Gen 3 backend: managed Postgres, sign-in (pages, emails, 429s), row level security and 403s, migrations, local stack. Gen 2 (`amplify/backend.ts`, `npx ampx`, defineAuth with Google sign-in, define*, AI Kit, mobile) gets Gen 2 answers. Not for WordPress (Lightsail), ECS/EKS or Gen 1.",
    "skillVersion": "v3",
    "categories": [
        "aws-core"
    ]
}
```

## 3. Install the Official `aws-amplify` Skill

Command:
```powershell
aws agent-toolkit add-skill --skill-name aws-amplify --region us-east-1
```

Output (exit code 0):
```text
Installed aws-amplify (v3) to Codex - C:\Users\yefan/.agents/skills/.
```

## 4. Verify Installed Skills

Command:
```powershell
aws agent-toolkit list-installed-skills
```

Output (exit code 0):
```json
{
    "skills": [
        {
            "agent": "Universal (Codex, Devin, Gemini CLI, OpenCode, Windsurf)",
            "name": "aws-amplify",
            "path": "C:\\Users\\yefan/.agents\\skills\\aws-amplify\\SKILL.md"
        }
    ]
}
```

## 5. Skill Usage Record

- Loaded and reviewed `SKILL.md` (`version: 3`) and `references/getting-started.md` before scaffolding or deploying.
- Confirmed Amplify Gen 3 defaults (`aws amplifygen3`, `amplify.jsonc`, Basic plan `$0/mo`, Next.js `>=15.5.15 <16 || >=16.2.0` with `@aws-amplifygen3/adapter-nextjs`, output directory `.amplify/`, PostgreSQL 17 with migrations and mandatory grants + RLS policies).
- No AWS credentials or secrets are recorded in this log.
