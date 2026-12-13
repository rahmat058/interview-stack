export type PlaybookPhaseKey = "define" | "model" | "deliver" | "harden";

export type PlaybookTone = "accent" | "info" | "warning" | "danger";

export interface PlaybookPhase {
  key: PlaybookPhaseKey;
  label: string;
  title: string;
  description: string;
  icon: string;
  accent: string;
  tone: PlaybookTone;
}

export interface PlaybookStep {
  id: string;
  step: number;
  fileName: string;
  title: string;
  shortTitle: string;
  persona: string;
  summary: string;
  useWhen: string;
  inputs: string[];
  deliverables: string[];
  prompt: string;
  icon: string;
  phase: PlaybookPhaseKey;
}

export const DOCS_TREE = `docs/
├── 1. PRD.md
├── 2. DESIGN.md
├── 3. ARCHITECTURE.md
├── 4. DATABASE.md
├── 5. API.md
├── 6. AGENTS.md
├── 7. Readme.md
├── 8. Project Implementation
├── 9. Setup
├── 10. Feature Development
├── 11. Authentication & Security
├── 12. MCP Connection
├── 13. Integrations
├── 14. Testing & QA
└── 15. Debugging`;

export const PLAYBOOK_PHASES: PlaybookPhase[] = [
  {
    key: "define",
    label: "Define",
    title: "Frame the product",
    description: "Turn a rough idea into a shared definition of what is being built and why.",
    icon: "Compass",
    accent: "accent-violet",
    tone: "accent",
  },
  {
    key: "model",
    label: "Model",
    title: "Design the system",
    description: "Lock the data, interface, and agent contracts before code starts moving.",
    icon: "Boxes",
    accent: "accent-sky",
    tone: "info",
  },
  {
    key: "deliver",
    label: "Deliver",
    title: "Hand off the build",
    description: "Give the coding agent an execution plan, setup path, and feature-level spec.",
    icon: "FileText",
    accent: "accent-amber",
    tone: "warning",
  },
  {
    key: "harden",
    label: "Harden",
    title: "Make it production-ready",
    description: "Secure, integrate, test, and debug the system before it reaches users.",
    icon: "ShieldCheck",
    accent: "accent-rose",
    tone: "danger",
  },
];

export const PLAYBOOK_STEPS: PlaybookStep[] = [
  {
    id: "prd",
    step: 1,
    fileName: "1_PRD.md",
    title: "Product requirements",
    shortTitle: "PRD",
    persona: "Senior Product Manager + Software Architect",
    summary:
      "The source of truth for the product. It defines the problem, users, journeys, scope, and success criteria the agent must build against.",
    useWhen: "You have an idea but no shared definition of what done looks like.",
    inputs: ["Project idea"],
    deliverables: [
      "Problem, value proposition, and target users",
      "Core journeys and user stories",
      "Functional and non-functional requirements",
      "MVP scope, out-of-scope items, success criteria",
    ],
    icon: "ClipboardCheck",
    phase: "define",
    prompt: `You are a senior Product Manager and Software Architect experienced in taking products from idea to production.

CONTEXT:
I want to build: [PROJECT IDEA]

TASK:
Create a complete PRD.md that will become the source of truth for the coding agent.

Include:
- Problem, value proposition and target users
- Core user journeys and user stories
- Features and functional requirements
- Non-functional requirements
- Pages/screens
- Roles and permissions
- Data requirements
- Integrations
- Loading, empty and error states
- MVP scope, out-of-scope items and success criteria

RULES:
Do not write code. Do not invent unnecessary features. Avoid over-engineering. Clearly label assumptions and flag decisions requiring my approval.

OUTPUT:
Return only clean Markdown ready to save as PRD.md.`,
  },
  {
    id: "design",
    step: 2,
    fileName: "2_DESIGN.md",
    title: "Product design system",
    shortTitle: "Design",
    persona: "Senior Product Designer + UX/UI Systems expert",
    summary:
      "Turns the PRD into a visual and interaction contract: tokens, components, states, responsive rules, and accessibility.",
    useWhen: "The product is defined, but the interface still lives in different people's heads.",
    inputs: ["PRD"],
    deliverables: [
      "Visual direction and design principles",
      "Color, type, spacing, and layout tokens",
      "Reusable component and form rules",
      "Loading, empty, error, and responsive states",
    ],
    icon: "Layout",
    phase: "define",
    prompt: `You are a senior Product Designer and UX/UI Design Systems expert specializing in production web applications.

CONTEXT:
Use PRD.md as the product source of truth.

TASK:
Create DESIGN.md as the single source of truth for the application's visual design and UX.

Define:
- Visual direction and design principles
- Colors and typography
- Spacing and layout system
- Reusable UI components
- Navigation and forms
- Loading, empty and error states
- Interactions and animations
- Responsive behavior
- Accessibility requirements
- Page-level layout guidance

RULES:
Prioritize usability and consistency. Avoid generic AI-generated SaaS design and unnecessary decoration. Define reusable rules, not one-off styling.

OUTPUT:
Return only clean Markdown ready to save as DESIGN.md.`,
  },
  {
    id: "architecture",
    step: 3,
    fileName: "3_ARCHITECTURE.md",
    title: "System architecture",
    shortTitle: "Architecture",
    persona: "Senior Software Architect",
    summary:
      "Chooses the simplest reliable stack and maps frontend, backend, data flow, security boundaries, and deployment.",
    useWhen: "Design is agreed and you need one build path instead of competing opinions.",
    inputs: ["PRD", "Design"],
    deliverables: [
      "Recommended stack with reasoning",
      "Frontend/backend architecture and data flow",
      "Folder structure and API architecture",
      "Security boundaries, testing, and deployment",
    ],
    icon: "Network",
    phase: "define",
    prompt: `You are a senior Software Architect specializing in secure, scalable and maintainable applications.

CONTEXT:
Use PRD.md and DESIGN.md as the source of truth.

TASK:
Create ARCHITECTURE.md defining exactly how this product should be built.

Include:
- Recommended tech stack with reasoning
- Frontend/backend architecture
- Data flow
- Folder structure
- Database interaction
- Authentication/authorization
- API architecture
- External services
- AI architecture if needed
- Environment configuration
- Error handling
- Security boundaries
- Testing and deployment approach

RULES:
Choose the simplest reliable architecture. Avoid unnecessary dependencies, microservices or infrastructure. Separate MVP requirements from future scalability.

OUTPUT:
Return only clean Markdown ready to save as ARCHITECTURE.md.`,
  },
  {
    id: "database",
    step: 4,
    fileName: "4_DATABASE.md",
    title: "Database and backend",
    shortTitle: "Backend",
    persona: "Senior Full-Stack Developer + Database expert",
    summary:
      "The prompt targets BACKEND.md: schema, relationships, indexes, migrations, modules, validation, logging, and local run steps.",
    useWhen: "Architecture is fixed and the data model plus backend modules need to be buildable.",
    inputs: ["PRD", "Design", "Architecture"],
    deliverables: [
      "Tables, fields, types, relationships, and ER diagram",
      "Indexing, performance, and migration steps",
      "Backend folder structure and core modules",
      "Validation, logging, scalability, and local test steps",
    ],
    icon: "Database",
    phase: "model",
    prompt: `You are a senior Full-Stack Developer and Database expert with deep expertise in designing and implementing scalable database schemas, backend logic, and data management for modern web applications.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md, SETUP.md and FEATURES.md as the source of truth.

TASK:
Create BACKEND.md with detailed implementation guide for database and backend development of this project.

Include:
- Database schema design with detailed table structures (fields, types, relationships)
- ER diagram (text-based or mermaid)
- Indexing strategy and performance considerations
- Database migrations (step-by-step with example commands)
- Seed data (if required)
- Backend technology stack setup (frameworks, libraries, versions)
- Folder structure for backend code
- Implementation of core backend modules (with file structure and key functions)
- API endpoints with database interactions (reference from API.md)
- Business logic and data flow for each feature
- Error handling and logging strategy
- Data validation and sanitization
- Scalability considerations (caching, query optimization, pagination, etc.)
- Environment variables and configuration (from SETUP.md)
- How to run and test the backend locally (with commands)

RULES:
Make the guide detailed, practical and easy to follow for a developer. Use clear headings, code blocks for important commands or schema examples, and diagrams where helpful. Do not include full frontend code, only backend and database implementation details. Keep it aligned with all previous documents and ensure consistency.

OUTPUT:
Return only clean Markdown ready to save as BACKEND.md.`,
  },
  {
    id: "api",
    step: 5,
    fileName: "5_API.md",
    title: "API specification",
    shortTitle: "API",
    persona: "Senior API Design + Backend Systems expert",
    summary:
      "Defines the contract between frontend, backend, and agents: endpoints, schemas, validation, status codes, and security.",
    useWhen: "The backend model exists and every caller needs the same explicit contract.",
    inputs: ["PRD", "Architecture", "Backend"],
    deliverables: [
      "Base URL, versioning, auth, and authorization",
      "Every endpoint with method, path, and purpose",
      "Request/response schemas and status codes",
      "Validation, pagination, rate limits, and error codes",
    ],
    icon: "Workflow",
    phase: "model",
    prompt: `You are a senior API Design and Backend Systems expert specializing in scalable, secure and well-documented APIs.

CONTEXT:
Use PRD.md, ARCHITECTURE.md and DATABASE.md as the source of truth.

TASK:
Create API.md defining the complete API specification for this project.

Include:
- Base URL and versioning strategy
- Authentication and authorization
- List of all endpoints (method, path, purpose)
- Request and response schemas
- Path parameters, query parameters and request body
- Success and error responses (with status codes)
- Validation rules
- Rate limiting if applicable
- Pagination, filtering and sorting if applicable
- Webhooks if applicable
- File upload/download if applicable
- External API integrations (if any)
- Example requests and responses
- API error codes and messages
- Security considerations

RULES:
Keep the API design consistent with the PRD and architecture. Use clear and standard REST conventions. Do not include implementation code. Make the documentation clear, concise and easy for developers to follow.

OUTPUT:
Return only clean Markdown ready to save as API.md.`,
  },
  {
    id: "agents",
    step: 6,
    fileName: "6_AGENTS.md",
    title: "Agent system design",
    shortTitle: "Agents",
    persona: "Senior AI Agent Systems architect",
    summary:
      "Defines every agent, tool, trigger, prompt template, memory rule, and human-in-the-loop checkpoint before orchestration begins.",
    useWhen: "The app uses AI agents or MCP tools and needs a reliable collaboration model.",
    inputs: ["PRD", "Architecture", "Backend", "API"],
    deliverables: [
      "Agents, responsibilities, tools, and triggers",
      "Input/output formats and system prompt templates",
      "Memory, handoff, guardrails, and retry logic",
      "Observability, human review, and example workflows",
    ],
    icon: "Cpu",
    phase: "model",
    prompt: `You are a senior AI Agent Systems architect with deep experience in building reliable, maintainable and scalable AI agent workflows.

CONTEXT:
Use PRD.md, ARCHITECTURE.md, DATABASE.md and API.md as the source of truth.

TASK:
Create AGENTS.md defining the AI agent system for this project.

Include:
- List of all agents and their purpose
- Responsibilities and capabilities of each agent
- Tools and MCP servers each agent can use
- Triggers and when each agent runs
- Input and output format for each agent
- Agent prompt templates (system prompts)
- How agents collaborate and handoff tasks
- Memory and context management strategy
- Guardrails and safety rules
- Error handling and retry logic
- Logging and observability for agent actions
- Human-in-the-loop points (if any)
- Scalability considerations
- Example agent workflows for key user journeys

RULES:
Keep the agent definitions practical and aligned with the PRD and architecture. Do not include implementation code. Make the document clear, structured and easy for future development and maintenance.

OUTPUT:
Return only clean Markdown ready to save as AGENTS.md.`,
  },
  {
    id: "readme",
    step: 7,
    fileName: "7_README.md",
    title: "Project README",
    shortTitle: "README",
    persona: "Senior Technical Writer + Educator",
    summary:
      "Packages the project for the next developer: overview, stack, folder map, setup, configuration, API and agent summaries.",
    useWhen: "The core docs exist and a new contributor needs one reliable entry point.",
    inputs: ["PRD", "Architecture", "Backend", "API", "Agents"],
    deliverables: [
      "Overview, features, stack, and folder structure",
      "Setup, run, environment, and database steps",
      "API and agent summaries",
      "Usage examples, contributing, roadmap, and license",
    ],
    icon: "BookOpen",
    phase: "deliver",
    prompt: `You are a senior Technical Writer and Educator with deep knowledge in creating clear, beginner-friendly and structured documentation.

CONTEXT:
Use PRD.md, ARCHITECTURE.md, DATABASE.md, API.md and AGENTS.md as the source of truth.

TASK:
Create README.md for this project with complete documentation.

Include:
- Project overview and purpose
- Key features
- Tech stack (from PRD and ARCHITECTURE)
- Folder structure with brief explanation
- Setup and installation steps
- How to run the project (development and production)
- Configuration and environment variables
- Database setup (reference from DATABASE.md)
- API list (summary from API.md)
- AI agents overview (summary from AGENTS.md)
- Usage instructions and example workflows
- Contributing guidelines
- Future improvements / roadmap
- License section
- Any other important details a developer needs to know

RULES:
Keep the documentation clear, well-structured and beginner-friendly. Use proper Markdown formatting with headings, subheadings and bullet points. Be concise but complete. Do not include implementation code. Make it easy for anyone to understand and start working on the project.

OUTPUT:
Return only clean Markdown ready to save as README.md.`,
  },
  {
    id: "plan",
    step: 8,
    fileName: "8_PLAN.md",
    title: "Implementation plan",
    shortTitle: "Plan",
    persona: "Senior Technical Project Manager + Full-Stack Developer",
    summary:
      "Converts the documents into phased execution: tasks, dependencies, milestones, priority, and production-readiness steps.",
    useWhen: "You need an ordered build sequence the agent can execute without guessing.",
    inputs: ["PRD", "Design", "Architecture", "Backend", "API", "Agents"],
    deliverables: [
      "Timeline, phases, milestones, and deliverables",
      "Tasks broken down by module and feature",
      "Dependencies, effort, and priority",
      "Testing, deployment, and launch steps",
    ],
    icon: "ListChecks",
    phase: "deliver",
    prompt: `You are a senior Technical Project Manager and Full-Stack Developer with deep experience in planning and executing scalable software projects from documentation to production.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md and AGENTS.md as the source of truth.

TASK:
Create PLAN.md with a detailed, step-by-step implementation plan for this project.

Include:
- Overall project timeline and phases
- Breakdown of tasks by module/feature
- Dependencies between tasks
- Recommended tech stack and tools to use
- Milestones and deliverables for each phase
- Estimated effort or priority for each task (e.g., High / Medium / Low)
- Database and backend setup steps
- Frontend setup and UI implementation steps
- API development and integration steps
- AI agents and MCP integration steps (if applicable)
- Testing, deployment and production readiness steps

RULES:
Make the plan practical, realistic and easy to follow. Use clear headings and structured format (phases, tasks, checklists). Keep technical details appropriate for a developer. Do not include code implementation, only the execution plan. Align all tasks with the requirements in the PRD, design and architecture documents.

OUTPUT:
Return only clean Markdown ready to save as PLAN.md.`,
  },
  {
    id: "setup",
    step: 9,
    fileName: "9_SETUP.md",
    title: "Local setup guide",
    shortTitle: "Setup",
    persona: "Senior Full-Stack Developer + DevOps expert",
    summary:
      "Removes environment friction with prerequisites, install steps, env files, database bootstrap, and verification checks.",
    useWhen: "A developer or agent needs to get the project running from a cold clone.",
    inputs: ["PRD", "Design", "Architecture", "Backend", "API", "Plan"],
    deliverables: [
      "Prerequisites and recommended editor setup",
      "Stack installation and repo bootstrap",
      "Environment variables and database migrations",
      "Run commands, verification steps, and troubleshooting",
    ],
    icon: "Terminal",
    phase: "deliver",
    prompt: `You are a senior Full-Stack Developer and DevOps expert with deep experience in setting up modern, scalable and production-ready projects.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md and PLAN.md as the source of truth.

TASK:
Create SETUP.md with complete step-by-step project setup instructions for this project.

Include:
- Prerequisites (software, tools, versions)
- Recommended development environment setup (VS Code, extensions, etc.)
- Tech stack installation steps (frontend, backend, database, etc.)
- Clone repository and folder structure creation
- Environment variables setup (.env files with examples)
- Database setup and initial migration steps
- API setup and local development configuration
- AI agents and MCP setup (if applicable)
- External integrations setup (if applicable)
- How to run the project locally (step-by-step commands)
- How to verify that everything is working (quick test steps)
- Common setup issues and troubleshooting tips

RULES:
Make the setup guide beginner-friendly, clear and easy to follow. Use proper headings, code blocks for commands, and short explanations. Do not include actual implementation code (only commands and configuration instructions). Keep it aligned with the decisions in the PRD, design, architecture and plan documents. Ensure the setup instructions work for both local development and future production environments.

OUTPUT:
Return only clean Markdown ready to save as SETUP.md.`,
  },
  {
    id: "features",
    step: 10,
    fileName: "10_FEATURES.md",
    title: "Feature build guide",
    shortTitle: "Features",
    persona: "Senior Full-Stack Developer",
    summary:
      "Breaks every feature into frontend, backend, database, agent, integration, and testing steps with clear file paths.",
    useWhen: "The plan is approved and each feature needs an end-to-end implementation recipe.",
    inputs: ["All documents through Setup"],
    deliverables: [
      "Feature list with scope and objectives",
      "Frontend, backend, and database steps",
      "Agent, MCP, and integration touchpoints",
      "File structure, dependencies, and test checklists",
    ],
    icon: "Braces",
    phase: "deliver",
    prompt: `You are a senior Full-Stack Developer with deep expertise in building and implementing features end-to-end, following clean architecture, best practices and scalable code standards.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md and SETUP.md as the source of truth.

TASK:
Create FEATURES.md with detailed step-by-step development guide for all features of this project.

Include:
- List of all features (from PRD with references)
- Breakdown of each feature with clear scope and objectives
- Step-by-step implementation plan for each feature
- Frontend development details (components, pages, state management, API calls)
- Backend development details (APIs, business logic, database changes)
- Database changes or migrations required for each feature
- AI agents integration steps (if applicable)
- MCP usage (if applicable)
- External integrations (if applicable)
- UI/UX reference from DESIGN.md
- API endpoints to be used (from API.md)
- File structure and code organization for each feature
- Testing checklist for each feature
- Dependencies between features
- Estimated effort and priority (from PLAN.md)
- Example user flow for each feature

RULES:
Make the document practical, detailed and easy to follow for a developer. Use clear headings, code file paths, and structured steps. Do not include full implementation code, only guidance and key logic. Keep it aligned with all previous documents and ensure consistency in naming, architecture and design.

OUTPUT:
Return only clean Markdown ready to save as FEATURES.md.`,
  },
  {
    id: "authentication",
    step: 11,
    fileName: "11_AUTHENTICATION.md",
    title: "Authentication and security",
    shortTitle: "Auth",
    persona: "Senior Full-Stack Developer + Security expert",
    summary:
      "Covers roles, registration, login, reset, tokens, protected routes, RBAC, account lifecycle, and security controls.",
    useWhen: "The app has users, permissions, or protected surfaces that must be specified before building.",
    inputs: ["Feature guide", "All prior documents"],
    deliverables: [
      "Auth approach, roles, and permissions",
      "Registration, login, reset, and social flows",
      "Token lifecycle, protected routes, and RBAC",
      "Security controls, testing checklist, and troubleshooting",
    ],
    icon: "ShieldCheck",
    phase: "harden",
    prompt: `You are a senior Full-Stack Developer and Security expert with deep expertise in implementing authentication and authorization for modern web applications following industry best practices.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md, SETUP.md, FEATURES.md and BACKEND.md as the source of truth.

TASK:
Create AUTHENTICATION.md with a detailed implementation guide for user authentication, authorization and user management for this project.

Include:
- Overview of authentication and authorization approach (e.g., JWT, OAuth, session-based)
- User roles and permissions (e.g., student, pro user, admin)
- User registration flow (step-by-step with API endpoints)
- Email verification (if required)
- Login flow (with request/response examples)
- Password reset flow
- Social login integration (e.g., Google, GitHub) if applicable
- Token management (access token, refresh token, expiry, storage)
- Protected routes and middleware (frontend and backend)
- Role-based access control (RBAC) implementation
- User profile management (update profile, change password)
- Account deletion / deactivation flow
- Security best practices (password hashing, rate limiting, CSRF protection, etc.)
- Environment variables and configuration
- Testing checklist for authentication flows
- Common issues and troubleshooting tips

RULES:
Make the document practical, detailed and easy to follow for a developer. Use clear headings, diagrams or flow descriptions where helpful, and code examples for key API requests/responses or configurations. Do not include full project code, only the implementation guide and key logic. Keep it aligned with all previous documents and ensure consistency across frontend, backend, database and architecture.

OUTPUT:
Return only clean Markdown ready to save as AUTHENTICATION.md.`,
  },
  {
    id: "mcp",
    step: 12,
    fileName: "12_MCP.md",
    title: "MCP connections",
    shortTitle: "MCP",
    persona: "Senior Full-Stack Developer + AI/MCP integration expert",
    summary:
      "Specifies MCP servers, installation, credentials, connection code, exposed tools, security, and testing.",
    useWhen: "Agents need external tools or context through Model Context Protocol servers.",
    inputs: ["Agent system", "Auth", "All prior documents"],
    deliverables: [
      "MCP server inventory and purpose",
      "Install, configuration, and connection steps",
      "Tool usage, example requests, and error handling",
      "Security, testing, troubleshooting, and extension path",
    ],
    icon: "Link2",
    phase: "harden",
    prompt: `You are a senior Full-Stack Developer and AI/MCP integration expert with deep experience in connecting and configuring Model Context Protocol (MCP) servers, AI agents and tools for modern web applications.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md, SETUP.md, FEATURES.md and AUTHENTICATION.md as the source of truth.

TASK:
Create MCP.md with a detailed step-by-step implementation guide for MCP connection and integration in this project.

Include:
- Overview of MCP and how it works in this project
- List of MCP servers to be used and their purpose (e.g., file access, web search, database queries, custom tools)
- Step-by-step setup and installation of each MCP server
- Configuration details (environment variables, credentials, permissions)
- Connection setup between the application and MCP servers (with example code snippets/commands)
- How AI agents will use MCP tools (reference from AGENTS.md)
- Tools and capabilities exposed by each MCP server
- Example MCP requests and responses
- Error handling and logging strategy
- Security considerations (API keys, access control, rate limits)
- Testing steps to verify MCP integration
- Troubleshooting common issues
- Scalability and performance tips
- How to add new MCP tools or servers in the future

RULES:
Make the document practical, detailed and easy to follow for a developer. Use clear headings, code examples, configuration snippets and diagrams where helpful. Do not include full implementation code (only setup, configuration and integration guidance). Keep it aligned with all previous documents and ensure consistency in naming, environment variables and architecture.

OUTPUT:
Return only clean Markdown ready to save as MCP.md.`,
  },
  {
    id: "integrations",
    step: 13,
    fileName: "13_INTEGRATIONS.md",
    title: "External integrations",
    shortTitle: "Integrations",
    persona: "Senior Full-Stack Developer + Integration expert",
    summary:
      "Documents every third-party service with credentials, environment variables, usage examples, retries, and monitoring.",
    useWhen: "The product depends on external APIs such as payments, email, storage, search, or AI.",
    inputs: ["Feature guide", "MCP", "All prior documents"],
    deliverables: [
      "Service inventory and integration purpose",
      "Credential, environment, and configuration steps",
      "Request/response examples and fallback behavior",
      "Rate limits, cost, security, monitoring, and testing",
    ],
    icon: "Boxes",
    phase: "harden",
    prompt: `You are a senior Full-Stack Developer and Integration expert with deep experience in connecting external APIs, third-party services and tools for modern web applications.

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
Return only clean Markdown ready to save as INTEGRATIONS.md.`,
  },
  {
    id: "testing",
    step: 14,
    fileName: "14_TESTING.md",
    title: "Testing and QA",
    shortTitle: "Testing",
    persona: "Senior Full-Stack Developer + QA expert",
    summary:
      "A complete quality strategy spanning unit, API, integration, E2E, performance, security, and CI/CD checks.",
    useWhen: "Feature work is underway and quality needs to be enforced, not improvised.",
    inputs: ["Feature guide", "All prior documents"],
    deliverables: [
      "Testing strategy, environments, tools, and frameworks",
      "Unit, API, integration, and E2E test guides",
      "Performance, security, database, and accessibility checks",
      "Bug template, CI pipeline, coverage goals, and commands",
    ],
    icon: "ClipboardCheck",
    phase: "harden",
    prompt: `You are a senior Full-Stack Developer and QA expert with deep expertise in testing modern web applications, including functional, integration, performance and security testing following industry best practices.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md, SETUP.md, FEATURES.md and all previous documents as the source of truth.

TASK:
Create TESTING.md with a detailed testing and QA guide for this project.

Include:
- Overall testing strategy (types of testing and goals)
- Test environment setup (local, staging, production)
- Testing tools and frameworks to be used (e.g., Playwright, Jest, Cypress, Postman, Pytest, etc., depending on tech stack)
- Unit testing guide (with example test cases)
- API testing guide (with example requests and expected responses)
- Integration testing guide
- End-to-end (E2E) testing guide (with key user flows)
- UI/UX testing checklist (cross-browser, responsive, accessibility)
- Performance testing (load testing, response time benchmarks)
- Security testing (common vulnerabilities, OWASP checks)
- Database testing (data integrity, migrations, backups)
- Test data (sample data and how to setup/seed)
- Test case list or example scenarios for each major feature (from FEATURES.md)
- Bug reporting template (with severity levels)
- Continuous testing in CI/CD pipeline (e.g., GitHub Actions)
- How to run all tests locally (with commands)
- Test coverage goals and reporting
- Known limitations or areas to monitor

RULES:
Make the document practical, detailed and easy to follow for a developer. Use clear headings, tables, example commands, and code snippets where helpful. Do not include full test code files (just examples and guidance). Keep it aligned with all previous documents and ensure consistency in feature names, endpoints and architecture.

OUTPUT:
Return only clean Markdown ready to save as TESTING.md.`,
  },
  {
    id: "debugging",
    step: 15,
    fileName: "15_DEBUGGING.md",
    title: "Debugging playbook",
    shortTitle: "Debugging",
    persona: "Senior Full-Stack Developer + Debugging expert",
    summary:
      "Closes the loop with symptom-to-cause fixes across frontend, backend, database, auth, MCP, integrations, and deployment.",
    useWhen: "The system is running and failures need a repeatable identify-isolate-fix-verify path.",
    inputs: ["Everything before it"],
    deliverables: [
      "Common failures with causes and step-by-step fixes",
      "Log reading and debugging tools per environment",
      "MCP, integration, database, and performance debugging",
      "Troubleshooting flow, checklists, and prevention practices",
    ],
    icon: "Wrench",
    phase: "harden",
    prompt: `You are a senior Full-Stack Developer and Debugging expert with deep experience in identifying and fixing issues in modern web applications, including frontend, backend, database, integrations and deployment environments.

CONTEXT:
Use PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md, PLAN.md, SETUP.md, FEATURES.md, AUTHENTICATION.md, MCP.md, INTEGRATIONS.md and TESTING.md as the source of truth.

TASK:
Create DEBUGGING.md with a detailed guide for debugging and troubleshooting common issues in this project.

Include:
- Common issues and errors (frontend, backend, database, authentication, MCP, integrations, deployment)
- Error messages with causes and step-by-step solutions
- How to read and interpret logs (app logs, database logs, API logs, server logs)
- Debugging tools and techniques (browser dev tools, API testing tools, database tools, IDE debugging, etc.)
- Environment-specific debugging (local, staging, production)
- How to debug MCP connections and AI agent issues
- How to debug external API integrations (rate limits, authentication, timeouts, etc.)
- Database debugging (query errors, connection issues, migrations)
- Performance debugging (slow queries, high memory/CPU, API latency)
- Step-by-step troubleshooting flow (identify -> isolate -> fix -> verify)
- Common edge cases and how to handle them
- Debugging checklist for each major feature (from FEATURES.md)
- How to use error tracking tools (e.g., Sentry, LogRocket, etc.)
- Best practices to prevent common issues in the future

RULES:
Make the document practical, detailed and easy to follow for a developer. Use clear headings, tables, example error logs, commands and code snippets where helpful. Do not include full project code, only debugging and troubleshooting guidance. Keep it aligned with all previous documents and ensure consistency in naming, file paths and configurations.

OUTPUT:
Return only clean Markdown ready to save as DEBUGGING.md.`,
  },
];

export function getPhase(key: PlaybookPhaseKey): PlaybookPhase {
  const phase = PLAYBOOK_PHASES.find((entry) => entry.key === key);
  if (!phase) throw new Error(`Unknown playbook phase: ${key}`);
  return phase;
}

export function getPlaybookPromptSequence(): string {
  return PLAYBOOK_STEPS.map(
    (step) => `# ${step.step}. ${step.fileName} — ${step.title}\n\n${step.prompt}`
  ).join("\n\n---\n\n");
}
