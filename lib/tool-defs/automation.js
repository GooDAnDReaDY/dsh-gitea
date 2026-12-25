export const AUTOMATION_TOOL_DEFS = [
  {
    name: 'gitea_automation',
    description: 'Declarative Gitea automation rules (.gitea/automation.json): read, validate, simulate, or run label/comment/close/assign actions for issues and pull requests. Mutating runs require automationEnabled and confirm: true.',
    parameters: {
      action: { type: 'string', required: true, enum: ['read', 'validate', 'simulate', 'run'], description: 'Automation action: read, validate, simulate, or run.' },
      event: { type: 'string', description: 'Webhook-style event name for simulate/run (issues, pull_request, issue_comment, push, workflow_run).' },
      payload: { type: 'object', additionalProperties: true, description: 'Webhook-style payload used to evaluate rule conditions.' },
      files: { type: 'array', items: { type: 'string' }, description: 'Changed file paths for path conditions.' },
      rule_id: { type: 'string', description: 'Optional rule id filter for simulate/run.' },
      cwd: { type: 'string', description: 'Local repository directory that may contain the rules file.' },
      rules_path: { type: 'string', description: 'Repository-relative rules path (default .gitea/automation.json).' },
      confirm: { type: 'boolean', description: 'Must be true for action=run to apply mutations.' },
      owner: { type: 'string', description: 'Repository owner.' },
      repo: { type: 'string', description: 'Repository name.' },
    },
  },
]
