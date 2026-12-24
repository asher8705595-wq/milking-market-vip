#!/bin/bash
# חוסך קרדיטים ב-Netlify: אם מאז הפרסום האחרון השתנו רק הנתונים (לא הקוד), לא מפרסמים מחדש. יציאה 0 = דילוג.
prev="$CACHED_COMMIT_REF"; [ -n "$prev" ] && git cat-file -e "$prev" 2>/dev/null || exit 1
[ "$prev" = "$COMMIT_REF" ] && exit 1
git diff --quiet "$prev" HEAD -- . ':!index.html' ':!scripts' ':!.github' || exit 1
strip() { git show "$1:index.html" | grep -v 'type="application/json" id="data"'; }
[ "$(strip "$prev" | sha1sum)" = "$(strip HEAD | sha1sum)" ]
