// Every Git/GitHub action Studio exposes as a one-click button, with the hover explanation.
// risk: safe = cannot lose work · care = changes shared history or other people see it · danger = can destroy work
export const GIT_ACTIONS = {
  sync: {
    title: 'Sync', risk: 'care', cmd: 'git pull --ff-only && git push',
    what: 'Gets the latest commits from GitHub, then uploads yours. One click to be up to date both ways.',
    when: 'Before you start working and before opening a pull request.',
    watch: 'If you and someone else both added commits, Studio stops and asks before combining them. It never rewrites history.',
  },
  commit: {
    title: 'Commit', risk: 'safe', cmd: 'git add -A && git commit -m "…"',
    what: 'Saves a snapshot of all changed files on this computer, with a message zot writes for you. Nothing is sent to GitHub yet.',
    when: 'Whenever a piece of work is done and the preview looks right.',
  },
  commitPush: {
    title: 'Commit & push', risk: 'care', cmd: 'git add -A && git commit && git push',
    what: 'Commits all changes and uploads them to GitHub in one step.',
    when: 'You are happy with the change and want it backed up or visible to the team.',
    watch: 'Pushed commits are visible to everyone with access to the repo.',
  },
  pull: {
    title: 'Pull', risk: 'safe', cmd: 'git pull --ff-only',
    what: 'Downloads new commits from GitHub into this branch.',
    when: 'Someone else pushed to this branch, or you worked on another computer.',
    watch: 'If you also have new local commits, use Sync instead so they get combined.',
  },
  push: {
    title: 'Push', risk: 'care', cmd: 'git push',
    what: 'Uploads your local commits on this branch to GitHub.',
    watch: 'Pushing to main deploys immediately on many projects. Studio asks before pushing to protected branches.',
  },
  fetch: {
    title: 'Fetch', risk: 'safe', cmd: 'git fetch --prune',
    what: 'Checks GitHub for new commits and branches without changing any of your files. Updates the ↑ ↓ counters.',
  },
  stash: {
    title: 'Stash', risk: 'safe', cmd: 'git stash push -u',
    what: 'Puts your uncommitted changes aside so you can switch branch with a clean folder. Bring them back later with Unstash.',
    watch: 'Stashes are local only. They are not backed up to GitHub.',
  },
  unstash: {
    title: 'Unstash', risk: 'care', cmd: 'git stash pop',
    what: 'Brings back the last changes you put aside.',
    watch: 'Can conflict if the same lines changed in the meantime.',
  },
  newBranch: {
    title: 'New branch', risk: 'safe', cmd: 'git switch -c <name> main',
    what: 'Starts a separate line of work from main, so experiments never touch the live site.',
    when: 'Every new feature, ticket or client site.',
  },
  switchBranch: {
    title: 'Switch branch', risk: 'safe', cmd: 'git switch <name>',
    what: 'Changes the files in the folder to another branch.',
    watch: 'Uncommitted changes come along with you. Studio offers to stash them first.',
  },
  createPR: {
    title: 'Create pull request', risk: 'safe', cmd: 'gh pr create --fill',
    what: 'Asks for this branch to be merged into main on GitHub. zot writes the title and description from your commits.',
    when: 'The feature is finished and should be reviewed or deployed.',
  },
  merge: {
    title: 'Squash & merge', risk: 'care', cmd: 'gh pr merge --squash --delete-branch',
    what: 'Combines all commits of the pull request into one and adds it to main, then deletes the branch.',
    watch: 'This usually deploys main. Make sure checks are green and the preview is right.',
  },
  undoCommit: {
    title: 'Undo last commit', risk: 'care', cmd: 'git reset --soft HEAD~1',
    what: 'Takes back the last commit but keeps all its changes in your files, so you can edit and commit again.',
    watch: 'Only safe if the commit is not pushed yet. Studio disables it otherwise.',
  },
  discard: {
    title: 'Discard all changes', risk: 'care', cmd: 'git stash push -u -m "studio-backup …"',
    what: 'Clears every uncommitted change and new file from the folder, back to the last commit.',
    watch: 'Everything is first saved as a backup stash named studio-backup, so Restore stash brings it all back. The backup stays until you delete it.',
  },
  deleteBranch: {
    title: 'Delete branch', risk: 'danger', cmd: 'git branch -d <name> && git push origin --delete <name>',
    what: 'Removes the branch locally and on GitHub.',
    watch: 'Commits that were never merged are lost. Studio refuses if the branch has unmerged work unless you confirm.',
  },
  openGitHub: {
    title: 'Open on GitHub', risk: 'safe',
    what: 'Opens this repository, branch or pull request in your browser.',
  },
  connectRepo: {
    title: 'Connect GitHub repository', risk: 'safe', cmd: 'gh repo create --private --source . --push',
    what: 'Creates a new GitHub repository for this folder (or links an existing one) so you can push, back up and open pull requests.',
  },
  initGit: {
    title: 'Start version control', risk: 'safe', cmd: 'git init',
    what: 'Turns this folder into a Git repository so every change is tracked and can be undone. Works without GitHub.',
  },
};
