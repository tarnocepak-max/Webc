import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PHOTO_SLOT_KEYS,
  buildPhotoEvidenceIncompleteErrorMessage,
  evaluatePhotoEvidenceCompleteness,
  evaluateReportPhotoEvidenceRequirement,
  isPersistedStoragePhotoUrl,
  isVerifiedPersistedPhotoSlot,
  MANDATORY_PHOTO_SLOT_KEYS,
  REQUIRED_MANDATORY_PHOTO_COUNT,
  TOTAL_PHOTO_SLOT_COUNT,
  validateSpeedTestMetadata
} from './photoEvidenceValidation';
import type { TechnicalPhotoSlot } from '../types/index.ts';

function makeSlot(
  slotKey: TechnicalPhotoSlot['slotKey'],
  overrides: Partial<TechnicalPhotoSlot> = {}
): TechnicalPhotoSlot {
  return {
    id: `evd_${slotKey}`,
    slotKey,
    title: slotKey,
    url: `/api/storage/adapter/download?storagePath=${encodeURIComponent(`technical-reports/WO-123/${slotKey}/photo.jpg`)}&category=technical-reports&woNumber=WO-123`,
    storagePath: `technical-reports/WO-123/${slotKey}/photo.jpg`,
    uploadedAt: '2026-11-26T04:00:00.000Z',
    uploadStatus: 'uploaded',
    ...overrides
  };
}

test('isPersistedStoragePhotoUrl accepts adapter download, public storage, uploads, and http(s) URLs, while rejecting data/blob URIs', () => {
  assert.equal(
    isPersistedStoragePhotoUrl('/api/storage/adapter/download?storagePath=technical-reports%2FWO-1%2Fcustomer_house%2Fa.jpg&category=technical-reports'),
    true
  );
  assert.equal(isPersistedStoragePhotoUrl('/api/storage/public/abc.jpg'), true);
  assert.equal(isPersistedStoragePhotoUrl('/uploads/wo/photo.jpg'), true);
  assert.equal(isPersistedStoragePhotoUrl('https://wiahuupjgpadxqiiarzi.supabase.co/storage/v1/object/sign/abc.jpg'), true);

  assert.equal(isPersistedStoragePhotoUrl('data:image/jpeg;base64,/9j/4AAQ'), false);
  assert.equal(isPersistedStoragePhotoUrl('blob:https://mora-jawskies.vercel.app/123'), false);
  assert.equal(isPersistedStoragePhotoUrl(''), false);
  assert.equal(isPersistedStoragePhotoUrl(undefined), false);
});

test('isVerifiedPersistedPhotoSlot rejects failed, uploading, pending_offline, data URI, and metadata-less slots', () => {
  assert.equal(isVerifiedPersistedPhotoSlot(makeSlot('customer_house')), true);
  assert.equal(isVerifiedPersistedPhotoSlot(makeSlot('customer_house', { uploadStatus: 'failed' })), false);
  assert.equal(isVerifiedPersistedPhotoSlot(makeSlot('customer_house', { uploadStatus: 'uploading' })), false);
  assert.equal(isVerifiedPersistedPhotoSlot(makeSlot('customer_house', { uploadStatus: 'pending_offline' })), false);
  assert.equal(isVerifiedPersistedPhotoSlot(makeSlot('customer_house'), { status: 'uploading' }), false);
  assert.equal(isVerifiedPersistedPhotoSlot(makeSlot('customer_house'), { status: 'failed' }), false);
  assert.equal(
    isVerifiedPersistedPhotoSlot(makeSlot('customer_house', { url: 'data:image/jpeg;base64,/9j/4AAQ' })),
    false
  );
  assert.equal(
    isVerifiedPersistedPhotoSlot(makeSlot('customer_house', { storagePath: undefined, uploadedAt: undefined })),
    false
  );
});

test('evaluatePhotoEvidenceCompleteness tracks mandatory #1, #2, #3 progressively (1/3 -> 2/3 -> 3/3)', () => {
  assert.deepEqual([...MANDATORY_PHOTO_SLOT_KEYS], ['customer_house', 'fat_pole', 'fat_attenuation']);

  const case1 = evaluatePhotoEvidenceCompleteness([makeSlot('customer_house')]);
  assert.equal(case1.mandatoryCount, 1);
  assert.equal(case1.verifiedTotalCount, 1);
  assert.equal(case1.isMandatoryComplete, false);
  assert.deepEqual(case1.missingMandatorySlots.map(s => s.slotKey), ['fat_pole', 'fat_attenuation']);

  const case2 = evaluatePhotoEvidenceCompleteness([makeSlot('customer_house'), makeSlot('fat_pole')]);
  assert.equal(case2.mandatoryCount, 2);
  assert.equal(case2.verifiedTotalCount, 2);
  assert.equal(case2.isMandatoryComplete, false);
  assert.deepEqual(case2.missingMandatorySlots.map(s => s.slotKey), ['fat_attenuation']);

  const case3 = evaluatePhotoEvidenceCompleteness([
    makeSlot('customer_house'),
    makeSlot('fat_pole'),
    makeSlot('fat_attenuation')
  ]);
  assert.equal(case3.mandatoryCount, 3);
  assert.equal(case3.verifiedTotalCount, 3);
  assert.equal(case3.isMandatoryComplete, true);
  assert.equal(case3.missingMandatorySlots.length, 0);
});

test('optional photos (#4-#7) increase total count cleanly after 3/3 but NEVER substitute for a missing mandatory slot', () => {
  // All 3 mandatory + 2 optional -> Mandatory stays 3/3, Total is 5/7
  const completeWithOptionals = evaluatePhotoEvidenceCompleteness({
    customer_house: makeSlot('customer_house'),
    fat_pole: makeSlot('fat_pole'),
    fat_attenuation: makeSlot('fat_attenuation'),
    fat_port: makeSlot('fat_port'),
    opm: makeSlot('opm')
  });
  assert.equal(completeWithOptionals.mandatoryCount, 3);
  assert.equal(completeWithOptionals.optionalCount, 2);
  assert.equal(completeWithOptionals.verifiedTotalCount, 5);
  assert.equal(completeWithOptionals.isMandatoryComplete, true);

  // Only 2 mandatory (#1 & #2) + 2 optional (#4 & #7) = 4 total photos, STILL only 2/3 mandatory!
  const missingMandatory3WithOptionals = evaluatePhotoEvidenceCompleteness([
    makeSlot('customer_house'),
    makeSlot('fat_pole'),
    makeSlot('fat_port'),
    makeSlot('opm')
  ]);
  assert.equal(missingMandatory3WithOptionals.mandatoryCount, 2);
  assert.equal(missingMandatory3WithOptionals.optionalCount, 2);
  assert.equal(missingMandatory3WithOptionals.verifiedTotalCount, 4);
  assert.equal(missingMandatory3WithOptionals.isMandatoryComplete, false);
  assert.deepEqual(missingMandatory3WithOptionals.missingMandatorySlots.map(s => s.slotKey), ['fat_attenuation']);

  const errMsg = buildPhotoEvidenceIncompleteErrorMessage(missingMandatory3WithOptionals);
  assert.match(errMsg, /Bukti Foto Fisik No\. 3/);
  assert.match(errMsg, /Foto Redaman FAT/);
  assert.match(errMsg, /2\/3/);
  assert.match(errMsg, /tidak dapat menggantikan slot foto wajib/i);
});

test('evaluatePhotoEvidenceCompleteness excludes failed/uploading slots even when card holds local data URI preview', () => {
  const mixed = evaluatePhotoEvidenceCompleteness(
    {
      customer_house: makeSlot('customer_house'),
      fat_pole: makeSlot('fat_pole', { uploadStatus: 'failed', url: 'data:image/jpeg;base64,localpreview' }),
      fat_attenuation: makeSlot('fat_attenuation', { uploadStatus: 'uploading', url: 'data:image/jpeg;base64,localpreview' })
    },
    {
      fat_pole: { status: 'failed' },
      fat_attenuation: { status: 'uploading' }
    }
  );
  assert.equal(mixed.mandatoryCount, 1);
  assert.equal(mixed.verifiedTotalCount, 1);
  assert.equal(mixed.uploadingCount, 1);
  assert.equal(mixed.failedCount, 1);
  assert.equal(mixed.isMandatoryComplete, false);
});

test('Unsuccess photo validation covers all 8 production scenarios with accurate A/B/C/D failure classifications', () => {
  const mandatorySlots = {
    customer_house: makeSlot('customer_house'),
    fat_pole: makeSlot('fat_pole'),
    fat_attenuation: makeSlot('fat_attenuation')
  };

  // Case 1: Mandatory 3/3, total 3 (no optional) -> REJECTED with Condition B (NOT "Foto Bukti Wajib Kurang")
  const case1 = evaluateReportPhotoEvidenceRequirement(mandatorySlots, 'PENDING');
  assert.equal(case1.isReady, false);
  assert.equal(case1.evaluation.mandatoryCount, 3);
  assert.equal(case1.evaluation.verifiedTotalCount, 3);
  assert.equal(case1.failureReason, 'UNSUCCESS_MIN_NOT_MET');
  assert.equal(case1.errorTitle, 'Foto Evidence Minimum Belum Terpenuhi');
  assert.doesNotMatch(case1.errorTitle, /Foto Bukti Wajib Kurang/i);

  // Case 2: Mandatory 3/3, total 4 (1 optional) -> ALLOWED across Pending, Reschedule, Cancel
  for (const status of ['PENDING', 'RESCHEDULE', 'CANCEL']) {
    const case2 = evaluateReportPhotoEvidenceRequirement(
      { ...mandatorySlots, fat_port: makeSlot('fat_port') },
      status
    );
    assert.equal(case2.isReady, true, `${status} with 3/3 + 4/7 must pass`);
    assert.equal(case2.evaluation.mandatoryCount, 3);
    assert.equal(case2.evaluation.verifiedTotalCount, 4);
    assert.equal(case2.failureReason, 'NONE');
  }

  // Case 3: Mandatory 3/3, total 5 (2 optional) -> ALLOWED (exact incident regression scenario!)
  const case3 = evaluateReportPhotoEvidenceRequirement(
    {
      ...mandatorySlots,
      fat_port: makeSlot('fat_port'),
      opm: makeSlot('opm')
    },
    'PENDING'
  );
  assert.equal(case3.isReady, true);
  assert.equal(case3.evaluation.mandatoryCount, 3);
  assert.equal(case3.evaluation.verifiedTotalCount, 5);
  assert.equal(case3.failureReason, 'NONE');

  // Case 4: Mandatory 3/3, total 7 (all 4 optional) -> ALLOWED
  const case4 = evaluateReportPhotoEvidenceRequirement(
    {
      ...mandatorySlots,
      fat_port: makeSlot('fat_port'),
      customer_install: makeSlot('customer_install'),
      barcode_sn: makeSlot('barcode_sn'),
      opm: makeSlot('opm')
    },
    'RESCHEDULE'
  );
  assert.equal(case4.isReady, true);
  assert.equal(case4.evaluation.mandatoryCount, 3);
  assert.equal(case4.evaluation.verifiedTotalCount, 7);

  // Case 5: Mandatory 2/3, total 5 (3 optional) -> REJECTED with Condition A ("Foto Wajib Belum Lengkap")
  const case5 = evaluateReportPhotoEvidenceRequirement(
    {
      customer_house: makeSlot('customer_house'),
      fat_pole: makeSlot('fat_pole'),
      fat_port: makeSlot('fat_port'),
      customer_install: makeSlot('customer_install'),
      opm: makeSlot('opm')
    },
    'CANCEL'
  );
  assert.equal(case5.isReady, false);
  assert.equal(case5.evaluation.mandatoryCount, 2);
  assert.equal(case5.evaluation.verifiedTotalCount, 5);
  assert.equal(case5.failureReason, 'MANDATORY_MISSING');
  assert.equal(case5.errorTitle, 'Foto Wajib Belum Lengkap');
  assert.match(case5.errorMessage, /Foto Redaman FAT/);

  // Case 6: 3/3 + 4 completed + 1 uploading pending (5 visible slots, 4 verified) -> Condition C ("Foto Masih Upload")
  const case6 = evaluateReportPhotoEvidenceRequirement(
    {
      ...mandatorySlots,
      fat_port: makeSlot('fat_port'),
      opm: makeSlot('opm', { url: 'data:image/jpeg;base64,uploading', uploadStatus: 'uploading' })
    },
    'PENDING',
    { opm: { status: 'uploading' } }
  );
  assert.equal(case6.isReady, false);
  assert.equal(case6.evaluation.mandatoryCount, 3);
  assert.equal(case6.evaluation.verifiedTotalCount, 4);
  assert.equal(case6.evaluation.uploadingCount, 1);
  assert.equal(case6.failureReason, 'UPLOAD_IN_PROGRESS');
  assert.equal(case6.errorTitle, 'Foto Masih Upload');

  // Case 7: 3/3 + 5 previews with only 3 completed (2 unuploaded data/blob/offline previews) -> REJECTED with verified=3
  const case7 = evaluateReportPhotoEvidenceRequirement(
    {
      ...mandatorySlots,
      fat_port: makeSlot('fat_port', { url: 'data:image/jpeg;base64,previewOnly', storagePath: undefined, uploadedAt: undefined, uploadStatus: undefined }),
      opm: makeSlot('opm', { url: 'blob:https://example.com/temp-preview', uploadStatus: 'pending_offline' })
    },
    'PENDING'
  );
  assert.equal(case7.isReady, false);
  assert.equal(case7.evaluation.mandatoryCount, 3);
  assert.equal(case7.evaluation.verifiedTotalCount, 3);
  assert.equal(case7.failureReason, 'UNSUCCESS_MIN_NOT_MET');
  assert.equal(case7.errorTitle, 'Foto Evidence Minimum Belum Terpenuhi');

  // Case 7b: Failed upload slot -> Condition D ("Upload Foto Gagal")
  const case7Failed = evaluateReportPhotoEvidenceRequirement(
    {
      ...mandatorySlots,
      fat_port: makeSlot('fat_port', { url: 'data:image/jpeg;base64,failed', uploadStatus: 'failed' })
    },
    'PENDING',
    { fat_port: { status: 'failed' } }
  );
  assert.equal(case7Failed.isReady, false);
  assert.equal(case7Failed.evaluation.mandatoryCount, 3);
  assert.equal(case7Failed.evaluation.verifiedTotalCount, 3);
  assert.equal(case7Failed.evaluation.failedCount, 1);
  assert.equal(case7Failed.failureReason, 'UPLOAD_FAILED');
  assert.equal(case7Failed.errorTitle, 'Upload Foto Gagal');

  // Case 8: 3/3 + 4 after 1 deleted -> recalculated 3 and REJECTED
  const afterDeleteSlots = {
    ...mandatorySlots,
    fat_port: null
  };
  const case8 = evaluateReportPhotoEvidenceRequirement(afterDeleteSlots, 'PENDING');
  assert.equal(case8.isReady, false);
  assert.equal(case8.evaluation.mandatoryCount, 3);
  assert.equal(case8.evaluation.verifiedTotalCount, 3);
  assert.equal(case8.failureReason, 'UNSUCCESS_MIN_NOT_MET');
  assert.equal(case8.errorTitle, 'Foto Evidence Minimum Belum Terpenuhi');
});

test('Capture SpeedTest is configured as slot #8 (Opsional), keeps 7 SOP order, and reaches 8/8 valid total', () => {
  assert.equal(REQUIRED_MANDATORY_PHOTO_COUNT, 3);
  assert.equal(TOTAL_PHOTO_SLOT_COUNT, 8);
  assert.deepEqual([...ALL_PHOTO_SLOT_KEYS], [
    'customer_house',
    'fat_pole',
    'fat_attenuation',
    'fat_port',
    'customer_install',
    'barcode_sn',
    'opm',
    'speedtest'
  ]);

  // All 8 slots uploaded -> 3/3 Wajib, 8/8 Valid
  const full8 = evaluatePhotoEvidenceCompleteness({
    customer_house: makeSlot('customer_house'),
    fat_pole: makeSlot('fat_pole'),
    fat_attenuation: makeSlot('fat_attenuation'),
    fat_port: makeSlot('fat_port'),
    customer_install: makeSlot('customer_install'),
    barcode_sn: makeSlot('barcode_sn'),
    opm: makeSlot('opm'),
    speedtest: makeSlot('speedtest', {
      captureMethod: 'gallery',
      speedtest: { downloadMbps: 98.5, uploadMbps: 44.2, pingMs: 12 }
    })
  });
  assert.equal(full8.mandatoryCount, 3);
  assert.equal(full8.requiredMandatoryCount, 3);
  assert.equal(full8.optionalCount, 5);
  assert.equal(full8.verifiedTotalCount, 8);
  assert.equal(full8.totalSlotCount, 8);
  assert.equal(full8.isMandatoryComplete, true);

  // Legacy WO without speedtest (3 mandatory only) still passes Completed
  const legacy3 = evaluateReportPhotoEvidenceRequirement(
    {
      customer_house: makeSlot('customer_house'),
      fat_pole: makeSlot('fat_pole'),
      fat_attenuation: makeSlot('fat_attenuation')
    },
    'COMPLETE'
  );
  assert.equal(legacy3.isReady, true);
  assert.equal(legacy3.evaluation.totalSlotCount, 8);
});

test('validateSpeedTestMetadata validates positive decimals and allows empty values when optional', () => {
  assert.deepEqual(validateSpeedTestMetadata(undefined, { required: false }), { valid: true });
  assert.deepEqual(validateSpeedTestMetadata({}, { required: false }), {
    valid: true,
    sanitized: undefined
  });

  const ok = validateSpeedTestMetadata(
    { downloadMbps: '102.45', uploadMbps: '48,5', pingMs: 11.2 },
    { required: false }
  );
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.sanitized, { downloadMbps: 102.45, uploadMbps: 48.5, pingMs: 11.2 });

  const zeroRes = validateSpeedTestMetadata({ downloadMbps: 0 }, { required: false });
  assert.equal(zeroRes.valid, false);
  assert.match(zeroRes.error || '', /Download/i);

  const negRes = validateSpeedTestMetadata({ pingMs: -5 }, { required: false });
  assert.equal(negRes.valid, false);
  assert.match(negRes.error || '', /Ping/i);

  const reqEmpty = validateSpeedTestMetadata({}, { required: true });
  assert.equal(reqEmpty.valid, false);
  assert.match(reqEmpty.error || '', /wajib diisi/i);
});


