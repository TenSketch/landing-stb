-- Correct misleading original seed copy only if it still matches the initial migration.
-- Do not overwrite custom content written by an administrator.
UPDATE content_blocks SET
  body = 'Submit an advance transport inquiry with your pickup, destination, date and preferred vehicle. Our Singapore team will contact you to confirm availability; submitting a request does not reserve a car.',
  updated_at = NOW()
WHERE block_key = 'faq.booking' AND body LIKE 'You can book instantly through our website%';

UPDATE content_blocks SET
  body = 'No prepayment is required. After the trip our team collects payment in person by the agreed cash or card method. The exact fare is confirmed before your journey.',
  updated_at = NOW()
WHERE block_key = 'faq.payment' AND body LIKE 'We accept all major credit/debit cards and corporate billing%';

UPDATE content_blocks SET
  body = 'Please include your flight number when submitting an airport pickup inquiry. Our dispatch team will coordinate pickup timing and notify you about confirmed arrangements if your flight changes.',
  updated_at = NOW()
WHERE block_key = 'faq.flight' AND body LIKE 'Yes. For airport pickups we monitor your flight in real time%';

UPDATE content_blocks SET
  title = 'Private Singapore Transfers and Tour Charters',
  body = 'Plan your transport in advance. No prepayment required: our Singapore team will confirm your booking and quote before your trip.',
  updated_at = NOW()
WHERE block_key = 'hero.main' AND title = 'Majestic Hospitality Since 2014'
  AND body LIKE 'Singapore''s most trusted chauffeured transport%';
