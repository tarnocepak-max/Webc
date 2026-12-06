import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('LiveChatComposer separates Row 1 Toolbar (Kategori, Lampiran, Kamera) above Row 2 Message Input (textarea + Send)', () => {
  const composerSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/chat/LiveChatComposer.tsx'),
    'utf8'
  );

  const toolbarIdx = composerSrc.indexOf('data-testid="livechat-composer-toolbar"');
  const inputRowIdx = composerSrc.indexOf('data-testid="livechat-composer-input-row"');

  assert.ok(toolbarIdx !== -1, 'Row 1 toolbar container must exist');
  assert.ok(inputRowIdx !== -1, 'Row 2 input row container must exist');
  assert.ok(toolbarIdx < inputRowIdx, 'Toolbar must appear directly above the message input row');

  const toolbarSection = composerSrc.slice(toolbarIdx, inputRowIdx);
  const inputRowSection = composerSrc.slice(inputRowIdx);

  // Row 1 order: Kategori -> Lampiran -> Kamera
  const catIdx = toolbarSection.indexOf('<DropupSelect');
  const attachIdx = toolbarSection.indexOf('data-testid="livechat-attach-btn"');
  const cameraIdx = toolbarSection.indexOf('data-testid="livechat-camera-btn"');

  assert.ok(catIdx !== -1, 'Kategori DropupSelect must be inside Row 1 toolbar');
  assert.ok(attachIdx !== -1, 'Lampiran button must be inside Row 1 toolbar');
  assert.ok(cameraIdx !== -1, 'Kamera button must be inside Row 1 toolbar');
  assert.ok(catIdx < attachIdx && attachIdx < cameraIdx, 'Toolbar order must be Kategori, Lampiran, Kamera');

  // Row 2 must contain ONLY textarea + Send button (no Kategori/Lampiran/Kamera inside input row)
  assert.ok(!inputRowSection.includes('<DropupSelect'), 'Kategori must not be inside Row 2 input row');
  assert.ok(!inputRowSection.includes('<Paperclip'), 'Lampiran icon must not be inside Row 2 input row');
  assert.ok(!inputRowSection.includes('<Camera'), 'Kamera icon must not be inside Row 2 input row');

  assert.ok(inputRowSection.includes('<textarea'), 'Multiline textarea must be inside Row 2');
  assert.ok(
    inputRowSection.includes('placeholder="Ketik pesan..."'),
    'Textarea placeholder must be exactly "Ketik pesan..."'
  );
  assert.ok(inputRowSection.includes('data-testid="livechat-send-btn"'), 'Send button must be inside Row 2');
  assert.ok(inputRowSection.includes('disabled={!canSend}'), 'Send button must retain disabled state');
  assert.ok(inputRowSection.includes('isSubmitting ? <Loader2'), 'Send button must retain loading state');

  // Attachment preview, removal, camera capture, and Leader read-only mode remain intact
  assert.ok(composerSrc.includes('onRemoveAttachment(att.id)'), 'Attachment removal must remain intact');
  assert.ok(composerSrc.includes('capture="environment"'), 'Camera environment capture input must remain intact');
  assert.ok(composerSrc.includes('data-testid="livechat-leader-readonly"'), 'Leader read-only footer must remain intact');

  // Night Mode palette preserved alongside Light Mode glass/3D styling
  assert.ok(composerSrc.includes('dark:bg-[#0D162A]'), 'Night Mode composer background must be preserved');
  assert.ok(composerSrc.includes('dark:bg-[#15223D]'), 'Night Mode input/button surface must be preserved');
  assert.ok(composerSrc.includes('env(safe-area-inset-bottom)'), 'Safe area inset padding must be preserved');
  assert.ok(composerSrc.includes('visualViewport'), 'Android soft keyboard visualViewport handling must exist');
});
