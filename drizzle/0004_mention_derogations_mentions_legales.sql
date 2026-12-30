UPDATE settings
SET value = value
  || char(10) || char(10)
  || 'Dérogations et autorisations : les demandes de dérogation de tonnage et les demandes d''autorisation de livraison sont à la charge de l''utilisateur (exploitant ou chauffeur). L''application sert uniquement à signaler et alerter sur les limitations et les cas où une dérogation ou une autorisation serait nécessaire ; elle ne fait pas les demandes à la place de l''utilisateur.'
WHERE key = 'legalText'
  AND value NOT LIKE '%à la charge de l''utilisateur%';
