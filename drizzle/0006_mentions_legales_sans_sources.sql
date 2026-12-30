UPDATE settings
SET value = replace(
  value,
  ' (sources : OpenStreetMap, data.gouv.fr, API Adresse)',
  ''
)
WHERE key = 'legalText';
--> statement-breakpoint
UPDATE settings
SET value = value || char(10) || char(10) || 'Carte : © OpenStreetMap et ses contributeurs.'
WHERE key = 'legalText'
  AND value NOT LIKE '%© OpenStreetMap%';
