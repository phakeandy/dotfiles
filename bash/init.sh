# If not running interactively, don't do anything.
#
# Here is normal scenario:
#            Interactive                Non-interactive
# Login      e.g. ssh / tty login       e.g. Rarely use
# Non-login  e.g. Login                 e.g. bash -c 'foo'
#
# Interactive Login shell will load ~/.profile and Interactive Non-login shell
# will load ~/.bashrc by default.
case $- in
    *i*) ;;
      *) return;;
esac
# History Settings
# In Bash, history usally refer to the history list in memory for each shell
# session. When a shell exits, the history list is saved to a file.
HISTSIZE=10000                 # Set command history in current shell sessions.
HISTFILESIZE=20000             # Set ~/.bash_history maximum lines.

HISTCONTROL=ignoredups         # Remove duplicate history entries.
shopt -s histappend            # Append to the history file, don't overwrite it.

# Check the window size after each command and, if necessary, update the values
# of LINES and COLUMNS.
shopt -s checkwinsize
# shopt -s lithist
shopt -s globstar              # ** for recursive search

stty -ixon                     # Disable Ctrl-S

[ -d "$HOME/bin" ] && PATH="$HOME/bin:$PATH"
[ -d "$HOME/.local/bin" ] && PATH="$HOME/.local/bin:$PATH"

# Colorful Command.
if [ -x /usr/bin/dircolors ]; then
    test -r ~/.dircolors && eval "$(dircolors -b ~/.dircolors)" || eval "$(dircolors -b)"
    alias ls='ls --color=auto'
    alias dir='dir --color=auto'
    alias vdir='vdir --color=auto'

    alias grep='grep --color=auto'
    alias fgrep='fgrep --color=auto'
    alias egrep='egrep --color=auto'
fi
# Colored GCC warnings and errors.
export GCC_COLORS='error=01;31:warning=01;35:note=01;36:caret=01;32:locus=01:quote=01'

# Alias
alias ga='git add'
alias gaa='git add --all'
alias gb='git branch'
alias gc='git commit -v'
alias gcm='git commit -v'
alias gco='git checkout'
alias gdf='git diff -w'
alias glg='git log --oneline --graph'
alias gss='git status -s'
alias gst='git status'

alias ..='cd ..'


if [[ -x "$(command -v nvim)" ]]; then
	export EDITOR="nvim"
	export MANPAGER="nvim +Man!"
fi

if [[ -x "$(command -v fzf)" ]]; then
    eval "$(fzf --bash)"
    # Gruvbox palette, mirroring zsh/.config/zsh/init.zsh.
    FZF_THEME="--color=bg+:#3c3836,bg:#282828,spinner:#fabd2f,hl:#fb4934,fg:#ebdbb2,header:#fb4934,info:#83a598,pointer:#fabd2f,marker:#b8bb26,fg+:#ebdbb2,prompt:#8ec07c,hl+:#fb4934,selected-bg:#504945,border:#665c54,label:#ebdbb2"
    # Tokyo Night Day (light) palette, 想换回去把上面一行注释掉、解开下面这行
    # FZF_THEME="--color=fg:#3760bf,fg+:#2e7de9,hl:#188092,hl+:#d20065,bg+:#b7c1e3,info:#8990b3,prompt:#188092,pointer:#d20065,marker:#d20065,spinner:#d20065,header:#b15c00,border:#4094a3,label:#d20065,separator:#b15c00,scrollbar:#4094a3,query:#3760bf"
    export FZF_DEFAULT_OPTS="--height 50% --layout=reverse $FZF_THEME --bind ctrl-j:accept,ctrl-k:kill-line,pgup:half-page-up,pgdn:half-page-down,alt-<:first,alt->:last"
fi


# If lesspipe is available, enable it.
[ -x /usr/bin/lesspipe ] && eval "$(SHELL=/bin/sh lesspipe)"

## Source Other File
[ -f ~/.bash_aliases ] && . ~/.bash_aliases 
# [ -f $HOME/dotfiles/bash/prompt.sh ] && . $HOME/dotfiles/bash/prompt.sh
[ -f $HOME/dotfiles/bash/simple_prompt.sh ] && . $HOME/dotfiles/bash/simple_prompt.sh
[ -f $HOME/dotfiles/bash/scripts/ff.sh ] && . $HOME/dotfiles/bash/scripts/ff.sh

# Source bash-completion file.
if ! shopt -oq posix; then
  if [ -f /usr/share/bash-completion/bash_completion ]; then
    . /usr/share/bash-completion/bash_completion
  elif [ -f /etc/bash_completion ]; then
    . /etc/bash_completion
  fi
fi
