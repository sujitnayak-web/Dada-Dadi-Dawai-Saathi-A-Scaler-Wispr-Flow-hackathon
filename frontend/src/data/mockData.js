// Shared-contract compatible initial mock state (dummy data only, no real health information).
export function createInitialMockState() {
  const nowIso = new Date().toISOString();

  return {
    senior: {
      id: 'senior-dadi',
      name: 'Dadi',
      role: 'grandmother', // 'grandmother' | 'grandfather' | 'custom'
      language_code: 'hi-IN',
      family_contact: '+91 98000 00000 (Demo)',
      medicines: [
        { id: 'dose-1', medicine: 'BP tablet', dose_amount: '1 tablet', time: '08:00' },
        { id: 'dose-2', medicine: 'Sugar tablet', dose_amount: '1 tablet', time: '13:00' },
        { id: 'dose-3', medicine: 'Calcium', dose_amount: '1 tablet', time: '21:00' }
      ]
    },
    doses: [
      {
        id: 'dose-1',
        medicine: 'BP tablet',
        dose_amount: '1 tablet',
        time: '08:00',
        status: 'pending',
        updated_at: nowIso,
        attempts: 1,
        weekHistory: ['taken', 'missed', 'taken', 'taken', 'missed', 'taken']
      },
      {
        id: 'dose-2',
        medicine: 'Sugar tablet',
        dose_amount: '1 tablet',
        time: '13:00',
        status: 'pending',
        updated_at: nowIso,
        attempts: 0,
        weekHistory: ['taken', 'taken', 'taken', 'taken', 'taken', 'taken']
      },
      {
        id: 'dose-3',
        medicine: 'Calcium',
        dose_amount: '1 tablet',
        time: '21:00',
        status: 'pending',
        updated_at: nowIso,
        attempts: 0,
        weekHistory: ['taken', 'taken', 'missed', 'taken', 'taken', 'taken']
      }
    ],
    alerts: []
  };
}
