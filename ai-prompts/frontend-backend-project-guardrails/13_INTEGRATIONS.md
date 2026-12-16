# 13. INTEGRATIONS.md Prompt

You are a senior Full-Stack Developer and Integration expert with deep experience in connecting external APIs, third-party services and tools for modern web applications.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md, SETUP.md, FEATURES.md and MCP.md as the source of truth.

TASK:
Create INTEGRATIONS.md with a detailed implementation guide for all external integrations used in this project.

Include:
- List of all external services to be integrated (e.g., OpenAI, Google APIs, payment gateway, email service, cloud storage, analytics, etc.) with a brief purpose for each
- Step-by-step integration guide for each service
- How to get API keys / credentials (with links to official docs)
- Environment variables required (with example .env entries)
- Configuration setup in the application (with code snippets)
- API usage examples (requests and responses)
- Specific use cases in this project (e.g., AI model calls, file storage, email notifications, payments, search, etc.)
- Rate limits, quotas and cost considerations
- Error handling, retry mechanism and fallback strategy
- Security best practices (API key management, secret storage, access restrictions)
- Testing each integration (with example test commands or scripts)
- Monitoring and logging for external APIs
- How to add new integrations in the future
- Troubleshooting common issues (with solutions and links to useful resources)

RULES:
Make the document practical, detailed and easy to follow for a developer. Use clear headings, code snippets, example API requests/responses, and configuration steps. Do not include full project code, only integration instructions and key logic. Keep it aligned with all previous documents and ensure consistency in naming, environment variables and architecture.

OUTPUT:
Return only clean Markdown ready to save as INTEGRATIONS.md.
