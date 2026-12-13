#            Interactive                Non-interactive
# Login      e.g. ssh, tty login        e.g. rarely used
# Non-login  e.g. terminal emulator     e.g. zsh -c 'command', scripts
#
# Interactive login: .zshenv -> .zprofile -> .zshrc -> .zlogin
# Interactive non-login: .zshenv → .zshrc
# Non-interactive: only .zshenv (unless -i flag given)


bindkey -e  # emacs keybinding
bindkey '\e[1;5C' forward-word   # ctrl + ->
bindkey '\e[1;5D' backward-word  # ctrl + <-

bindkey "${terminfo[kcuu1]}" history-beginning-search-backward   # UP
bindkey "${terminfo[kcud1]}" history-beginning-search-forward    # DONW


# History Settings
HISTFILE=~/.zsh_history  # zsh has no built-in default value for HISTFILE, so we set explicitly.
HISTSIZE=50000  # the maximum number of history entries loaded into the shell's active memory during a session
SAVEHIST=50000  # the maximum number of lines written to history file (here is ~/.zsh_history)
setopt share_history   # for tmux mutible panel
setopt histignoredups  # Remove duplicate history entries

stty -ixon  # Disable Ctrl-S


# Add zsh-completions to fpath BEFORE compinit so they get discovered
# git clone --depth=1 https://github.com/zsh-users/zsh-completions ~/.local/opt/zsh-completions
[ -d "$HOME/.local/opt/zsh-completions/src" ] && fpath=("$HOME/.local/opt/zsh-completions/src" $fpath)

# Autoload is a zsh built-in command that handle lazy loading function in $fpath. 
# `-U` is Unalias. `-z` is zsh style function formating.
autoload -Uz compinit
compinit -d ~/.cache/zcompdump  # enable zsh built-in completion system
zstyle ':compinstall' filename "$HOME/.zshrc"


autoload -Uz edit-command-line
zle -N edit-command-line  # turn shell functions into new widgets
bindkey '^x^e' edit-command-line


if [ -x /usr/bin/dircolors ]; then
    test -r ~/.dircolors && eval "$(dircolors -b ~/.dircolors)" || eval "$(dircolors -b)"
    export LS_COLORS="$LS_COLORS:ow=30;44:" # fix ls color for folders with 777 permissions

    alias ls='ls --color=auto'
    #alias dir='dir --color=auto'
    #alias vdir='vdir --color=auto'

    alias grep='grep --color=auto'
    alias fgrep='fgrep --color=auto'
    alias egrep='egrep --color=auto'
    alias diff='diff --color=auto'
    alias ip='ip --color=auto'

    # Colorful Manpage
    export LESS_TERMCAP_mb=$(tput bold; tput setaf 2) # green
    export LESS_TERMCAP_md=$(tput bold; tput setaf 6) # cyan
    export LESS_TERMCAP_me=$(tput sgr0)
    export LESS_TERMCAP_so=$(tput bold; tput setaf 3; tput setab 4) # yellow on blue
    export LESS_TERMCAP_se=$(tput rmso; tput sgr0)
    export LESS_TERMCAP_us=$(tput smul; tput bold; tput setaf 7) # white
    export LESS_TERMCAP_ue=$(tput rmul; tput sgr0)
    export LESS_TERMCAP_mr=$(tput rev)
    export LESS_TERMCAP_mh=$(tput dim)
    export LESS_TERMCAP_ZN=$(tput ssubm)
    export LESS_TERMCAP_ZV=$(tput rsubm)
    export LESS_TERMCAP_ZO=$(tput ssupm)
    export LESS_TERMCAP_ZW=$(tput rsupm)
    export GROFF_NO_SGR=1         # For Konsole and Gnome-terminal

    # Take advantage of $LS_COLORS for completion as well
    zstyle ':completion:*' list-colors "${(s.:.)LS_COLORS}"
    zstyle ':completion:*:*:kill:*:processes' list-colors '=(#b) #([0-9]#)*=0=01;31'
fi


# define prompt. like PROMPT_COMMAND in bash
precmd() {
    local job_count=${#jobstates}
    local job_str=""
    if (( job_count > 0 )); then
        job_str="[${job_count}] "
    fi

    PS1="%S${job_str}\$%s "
}

# Alias
alias g="git" && compdef _git g=git
alias gco='git checkout' && compdef _git gco=git-checkout
alias gb='git branch' && compdef _git gb=git-branch
alias gd='git diff' && compdef _git gd=git-diff
alias ga='git add' && compdef _git ga=git-add
alias gaa='git add --all' && compdef _git ga=git-add
alias gcm='git commit -v' && compdef _git gcm=git-commit
alias glg='git log --oneline --graph' && compdef _git glg=git-log
alias glgg='git log --oneline --graph -5' && compdef _git glgg=git-log
alias gss='git status -s' && compdef _git gss=git-status
alias gst='git status' && compdef _git gst=git-status
alias gw='git worktree' && compdef _git gw=git-worktree
alias gwl='git worktree list' && compdef _git gw=git-worktree
alias gls='git ls-files' && compdef _git gls=git-ls-files
alias wip="git commit -v -m wip"
alias cx="codex --yolo"

# Default editor (nvim nightly at ~/.local/bin/nvim)
if command -v nvim >/dev/null 2>&1; then
	export EDITOR="nvim"
	export VISUAL="nvim"
	#export MANPAGER="nvim +Man!"  # 想让 man 也走 nvim 时取消注释
fi

if command -v fzf >/dev/null 2>&1; then
    eval "$(fzf --zsh)"
    # Gruvbox（跟 neovim 的 gruvbox-baby / tmux 的 gruvbox 对齐）
    FZF_THEME="--color=bg+:#3c3836,bg:#282828,spinner:#fabd2f,hl:#fb4934 \
               --color=fg:#ebdbb2,header:#fb4934,info:#83a598,pointer:#fabd2f \
               --color=marker:#b8bb26,fg+:#ebdbb2,prompt:#8ec07c,hl+:#fb4934 \
               --color=selected-bg:#504945 \
               --color=border:#665c54,label:#ebdbb2"
    # Catppuccin Mocha，想换回去把新加的四行注释掉、解开下面这几行
    # https://github.com/catppuccin/fzf/blob/main/themes/catppuccin-fzf-mocha.sh
    # FZF_THEME="--color=bg+:#313244,bg:#1E1E2E,spinner:#F5E0DC,hl:#F38BA8 \
    #            --color=fg:#CDD6F4,header:#F38BA8,info:#CBA6F7,pointer:#F5E0DC \
    #            --color=marker:#B4BEFE,fg+:#CDD6F4,prompt:#CBA6F7,hl+:#F38BA8 \
    #            --color=selected-bg:#45475A \
    #            --color=border:#6C7086,label:#CDD6F4"
    export FZF_DEFAULT_OPTS="--height 70% --layout=reverse $FZF_THEME \

                             --preview='cat {}' --preview-window hidden \
                             --bind change:first \
                             --bind 'ctrl-/:toggle-preview' \
                             --bind 'ctrl-u:half-page-up' \
                             --bind 'ctrl-d:half-page-down' \
                             --bind 'alt-<:first' \
                             --bind 'alt->:last'"
fi

[ -f $HOME/.apikeys ] && source $HOME/.apikeys

[ -d $HOME/go/bin ] && export PATH="$HOME/go/bin:$PATH"

if [[ -e /run/.containerenv ]]; then
    # 容器内以 pacman 装的为准：不引入 ~/.local/bin、~/go/bin 和宿主的 go
    export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$HOME/bin"
else
    export PATH=~/.local/bin:$PATH
    export PATH=~/bin:$PATH
    export PATH=$PATH:/usr/local/go/bin   # Go (official tarball install)
fi


[ -f "$HOME/.config/zsh/function.sh" ] && source "$HOME/.config/zsh/function.sh"
[ -f "$HOME/.config/zsh/cli.zsh" ] && source "$HOME/.config/zsh/cli.zsh"
