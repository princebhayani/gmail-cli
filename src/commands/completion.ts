const COMMANDS = [
  "auth",
  "unread",
  "today",
  "primary",
  "promotions",
  "social",
  "updates",
  "all",
  "search",
  "open",
  "read",
  "archive",
  "delete",
  "label",
  "unlabel",
  "relabel",
  "send",
  "send-ai",
  "reply",
  "attach",
  "summarize",
  "gemini",
  "labels",
  "drafts",
  "completion",
  "help",
];

const AUTH_SUBS = ["login", "status", "list", "logout"];
const GEMINI_SUBS = ["set", "status"];
const DRAFT_SUBS = ["create", "send", "open"];
const FLAGS = ["--account", "--json", "--plain", "--next", "--max", "--to", "--subject", "--body", "--cc", "--bcc", "--attach", "--download", "--open", "--model", "--prompt", "--ai", "--yes"];

function escapeForBash(s: string): string {
  return s.replace(/([\s\\"'$`])/g, "\\$1");
}

function escapeForFish(s: string): string {
  return s.replace(/'/g, "\\'");
}

export function completionBash(): string {
  const cmds = COMMANDS.map(escapeForBash).join(" ");
  const authSubs = AUTH_SUBS.map(escapeForBash).join(" ");
  const geminiSubs = GEMINI_SUBS.map(escapeForBash).join(" ");
  const draftSubs = DRAFT_SUBS.map(escapeForBash).join(" ");
  const flagsStr = FLAGS.map(escapeForBash).join(" ");
  /* In template literal, $ must be escaped to output literal $ for bash */
  return [
    "# Bash completion for pgm",
    "_pgm_completion() {",
    "  local cur=\"${COMP_WORDS[COMP_CWORD]}\"",
    "  local prev=\"${COMP_WORDS[COMP_CWORD-1]}\"",
    "  case \"$COMP_CWORD\" in",
    "    1)",
    `      COMPREPLY=($(compgen -W "${cmds}" -- "$cur"))`,
    "      ;;",
    "    2)",
    "      case \"$prev\" in",
    `        auth) COMPREPLY=($(compgen -W "${authSubs}" -- "$cur")) ;;`,
    `        gemini) COMPREPLY=($(compgen -W "${geminiSubs}" -- "$cur")) ;;`,
    `        draft) COMPREPLY=($(compgen -W "${draftSubs}" -- "$cur")) ;;`,
    "        *) COMPREPLY=() ;;",
    "      esac",
    "      ;;",
    "    *)",
    "      if [[ \"$prev\" == --* ]]; then",
    "        COMPREPLY=()",
    "      else",
    `        COMPREPLY=($(compgen -W "${flagsStr}" -- "$cur"))`,
    "      fi",
    "      ;;",
    "  esac",
    "}",
    "complete -F _pgm_completion pgm",
  ].join("\n");
}

export function completionZsh(): string {
  const cmds = COMMANDS.join(" ");
  const authSubs = AUTH_SUBS.join(" ");
  const geminiSubs = GEMINI_SUBS.join(" ");
  const draftSubs = DRAFT_SUBS.join(" ");
  const flagsStr = FLAGS.join(" ");
  return `# Zsh completion for pgm
_pgm() {
  local cur context state line
  _arguments -C -S -A "-*" \\
    "1: :(${cmds})" \\
    "2: :(auth:(${authSubs}) gemini:(${geminiSubs}) draft:(${draftSubs}))" \\
    "*: :(${flagsStr})"
}
compdef _pgm pgm
`;
}

export function completionFish(): string {
  const cmds = COMMANDS.map(escapeForFish).join(" ");
  const authSubs = AUTH_SUBS.map(escapeForFish).join(" ");
  const geminiSubs = GEMINI_SUBS.map(escapeForFish).join(" ");
  const draftSubs = DRAFT_SUBS.map(escapeForFish).join(" ");
  const flagsStr = FLAGS.map(escapeForFish).join(" ");
  return `# Fish completion for pgm
complete -c pgm -f
complete -c pgm -n "not __fish_seen_subcommand_from ${cmds}" -a "${cmds}"
complete -c pgm -n "__fish_seen_subcommand_from auth" -a "${authSubs}"
complete -c pgm -n "__fish_seen_subcommand_from gemini" -a "${geminiSubs}"
complete -c pgm -n "__fish_seen_subcommand_from draft" -a "${draftSubs}"
complete -c pgm -n "__fish_seen_subcommand_from ${cmds}" -a "${flagsStr}"
`;
}
