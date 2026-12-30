UPDATE settings
SET value = replace(
  replace(
    value,
    'à la charge de l''utilisateur (exploitant ou chauffeur)',
    'à la charge des utilisateurs'
  ),
  'à la place de l''utilisateur',
  'à la place des utilisateurs'
)
WHERE key = 'legalText';
