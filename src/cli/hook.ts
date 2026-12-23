{
  "ai-to-prod": 
    "PostToolUse": [
        "matcher": "write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content",
        "hooks": [
            "type": "command",
            "command": "./scripts/ai-to-prod-hook",
            "timeout": 15
        ]
    ]
}
