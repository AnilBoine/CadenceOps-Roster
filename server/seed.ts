import { DatabaseSync } from 'node:sqlite';

export function seedIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM employees').get() as { cnt: number };
  if (row.cnt > 0) {
    return;
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    // 1. Pods
    const insertPod = db.prepare(
      'INSERT INTO pods (name, description) VALUES (?, ?)'
    );
    const podDefs = [
      ['Alpha Pod', 'Beauty, Skincare & Personal Care D2C accounts'],
      ['Bravo Pod', 'Apparel, Footwear & Lifestyle D2C accounts'],
      ['Charlie Pod', 'Food, Beverage & Wellness D2C accounts'],
      ['Delta Pod', 'Home, Baby, Gear & Specialty D2C accounts'],
    ];
    const podIds: Record<string, number> = {};
    for (const [name, desc] of podDefs) {
      const res = insertPod.run(name, desc);
      podIds[name] = Number(res.lastInsertRowid);
    }

    // 2. Processes
    const insertProcess = db.prepare(
      'INSERT INTO processes (code, name, description) VALUES (?, ?, ?)'
    );
    const procDefs = [
      ['CS', 'Customer Support', 'Omnichannel ticket, chat, and voice customer care'],
      ['ACC', 'Abandoned Cart Conversions', 'Proactive outreach to recover incomplete checkouts'],
      ['NDR', 'Non-Delivery Report', 'Courier exception resolution and re-attempt coordination'],
      ['RET', 'Retention', 'Subscription renewals, win-back campaigns, and VIP care'],
      ['OPS', 'Order Ops', 'Order modifications, refunds, and warehouse escalations'],
    ];
    const procIds: Record<string, number> = {};
    for (const [code, name, desc] of procDefs) {
      const res = insertProcess.run(code, name, desc);
      procIds[code] = Number(res.lastInsertRowid);
    }

    // 3. Employees (34 employees across 4 pods: 4 pod leads + 30 specialists)
    const insertEmp = db.prepare(`
      INSERT INTO employees (
        name, email, role, pod_id, preferred_weekly_off,
        max_working_days_per_week, shift_window, skills_json, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    type EmpSeed = [
      string, // name
      string, // email
      'pod_lead' | 'specialist',
      string, // pod name
      number, // preferred_weekly_off (0=Sun..6=Sat)
      string, // shift_window
      string[] // skills
    ];

    const empSeeds: EmpSeed[] = [
      // Alpha Pod (9 members: 1 lead + 8 specialists)
      ['Ananya Sharma', 'ananya.sharma@cadenceops.io', 'pod_lead', 'Alpha Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR', 'RET', 'OPS']],
      ['Meera Iyer', 'meera.iyer@cadenceops.io', 'specialist', 'Alpha Pod', 0, '09:30-18:30', ['CS', 'ACC']],
      ['Rohan Deshmukh', 'rohan.deshmukh@cadenceops.io', 'specialist', 'Alpha Pod', 3, '10:00-19:00', ['ACC', 'RET']],
      ['Ishita Verma', 'ishita.verma@cadenceops.io', 'specialist', 'Alpha Pod', 6, '09:30-18:30', ['NDR', 'OPS']],
      ['Kabir Nair', 'kabir.nair@cadenceops.io', 'specialist', 'Alpha Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Neha Joshi', 'neha.joshi@cadenceops.io', 'specialist', 'Alpha Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Siddharth Rao', 'siddharth.rao@cadenceops.io', 'specialist', 'Alpha Pod', 2, '10:00-19:00', ['CS', 'RET', 'OPS']],
      ['Pooja Menon', 'pooja.menon@cadenceops.io', 'specialist', 'Alpha Pod', 0, '09:30-18:30', ['CS', 'ACC']],
      ['Devika Sen', 'devika.sen@cadenceops.io', 'specialist', 'Alpha Pod', 4, '09:30-18:30', ['CS', 'ACC', 'NDR', 'OPS']], // Float/backup specialist

      // Bravo Pod (8 members: 1 lead + 7 specialists)
      ['Vikram Malhotra', 'vikram.malhotra@cadenceops.io', 'pod_lead', 'Bravo Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR', 'RET', 'OPS']],
      ['Aarav Mehta', 'aarav.mehta@cadenceops.io', 'specialist', 'Bravo Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Tanvi Kapoor', 'tanvi.kapoor@cadenceops.io', 'specialist', 'Bravo Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Arjun Bhatia', 'arjun.bhatia@cadenceops.io', 'specialist', 'Bravo Pod', 1, '10:00-19:00', ['CS', 'NDR', 'OPS']],
      ['Sneha Pillai', 'sneha.pillai@cadenceops.io', 'specialist', 'Bravo Pod', 0, '09:30-18:30', ['CS', 'ACC', 'RET']],
      ['Karan Gill', 'karan.gill@cadenceops.io', 'specialist', 'Bravo Pod', 5, '09:30-18:30', ['CS', 'NDR']],
      ['Nandini Bose', 'nandini.bose@cadenceops.io', 'specialist', 'Bravo Pod', 0, '09:30-18:30', ['CS', 'ACC', 'OPS']],
      ['Harsh Vardhan', 'harsh.vardhan@cadenceops.io', 'specialist', 'Bravo Pod', 2, '10:00-19:00', ['CS', 'ACC', 'NDR', 'RET']], // Float/backup

      // Charlie Pod (9 members: 1 lead + 8 specialists)
      ['Priya Nair', 'priya.nair@cadenceops.io', 'pod_lead', 'Charlie Pod', 0, '09:00-18:00', ['CS', 'ACC', 'NDR', 'RET', 'OPS']],
      ['Riya Kulkarni', 'riya.kulkarni@cadenceops.io', 'specialist', 'Charlie Pod', 0, '09:00-18:00', ['CS', 'ACC']],
      ['Aditya Joshi', 'aditya.joshi@cadenceops.io', 'specialist', 'Charlie Pod', 3, '09:00-18:00', ['CS', 'ACC']],
      ['Simran Kaur', 'simran.kaur@cadenceops.io', 'specialist', 'Charlie Pod', 0, '09:30-18:30', ['CS', 'OPS']],
      ['Nikhil Hegde', 'nikhil.hegde@cadenceops.io', 'specialist', 'Charlie Pod', 6, '10:00-19:00', ['ACC', 'RET']],
      ['Aishwarya Roy', 'aishwarya.roy@cadenceops.io', 'specialist', 'Charlie Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Varun Khanna', 'varun.khanna@cadenceops.io', 'specialist', 'Charlie Pod', 0, '09:30-18:30', ['CS', 'RET', 'OPS']],
      ['Tanya Chatterjee', 'tanya.chatterjee@cadenceops.io', 'specialist', 'Charlie Pod', 4, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Manav Sinha', 'manav.sinha@cadenceops.io', 'specialist', 'Charlie Pod', 1, '09:30-18:30', ['CS', 'ACC', 'RET', 'OPS']], // Float/backup

      // Delta Pod (8 members: 1 lead + 7 specialists)
      ['Rajeshwar Patil', 'rajeshwar.patil@cadenceops.io', 'pod_lead', 'Delta Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR', 'RET', 'OPS']],
      ['Zoya Khan', 'zoya.khan@cadenceops.io', 'specialist', 'Delta Pod', 2, '09:30-18:30', ['CS', 'ACC']],
      ['Pranav Kulkarni', 'pranav.kulkarni@cadenceops.io', 'specialist', 'Delta Pod', 4, '09:30-18:30', ['CS', 'OPS']],
      ['Shruti Tiwari', 'shruti.tiwari@cadenceops.io', 'specialist', 'Delta Pod', 0, '10:00-19:00', ['RET', 'NDR']],
      ['Omkar Jadhav', 'omkar.jadhav@cadenceops.io', 'specialist', 'Delta Pod', 0, '09:30-18:30', ['CS', 'ACC', 'NDR']],
      ['Lavanya Reddy', 'lavanya.reddy@cadenceops.io', 'specialist', 'Delta Pod', 0, '09:30-18:30', ['CS', 'ACC', 'OPS']],
      ['Farhan Siddiqui', 'farhan.siddiqui@cadenceops.io', 'specialist', 'Delta Pod', 0, '09:30-18:30', ['CS', 'NDR', 'RET']],
      ['Kriti Bansal', 'kriti.bansal@cadenceops.io', 'specialist', 'Delta Pod', 3, '09:30-18:30', ['CS', 'ACC', 'NDR', 'RET']], // Float/backup
    ];

    const empIds: Record<string, number> = {};
    for (const [name, email, role, podName, prefOff, shift, skills] of empSeeds) {
      const res = insertEmp.run(
        name,
        email,
        role,
        podIds[podName],
        prefOff,
        6,
        shift,
        JSON.stringify(skills)
      );
      empIds[name] = Number(res.lastInsertRowid);
    }

    // Link Pod Leads to Pods
    const updatePodLead = db.prepare('UPDATE pods SET lead_employee_id = ? WHERE id = ?');
    updatePodLead.run(empIds['Ananya Sharma'], podIds['Alpha Pod']);
    updatePodLead.run(empIds['Vikram Malhotra'], podIds['Bravo Pod']);
    updatePodLead.run(empIds['Priya Nair'], podIds['Charlie Pod']);
    updatePodLead.run(empIds['Rajeshwar Patil'], podIds['Delta Pod']);

    // 4. Brands (20 Brands: 16 single-resource [80%], 4 multi-employee [20%])
    const insertBrand = db.prepare(
      'INSERT INTO brands (name, pod_id, tier, notes) VALUES (?, ?, ?, ?)'
    );
    const brandDefs: [string, string, 'Standard' | 'Growth' | 'Enterprise', string][] = [
      // Multi-employee brands (4 = 20%)
      ['Lumina Skin', 'Alpha Pod', 'Enterprise', 'Multi-employee brand with separate CS, ACC, and NDR specialists'],
      ['Kinetix Gear', 'Delta Pod', 'Enterprise', 'Multi-employee brand with overlapping CS peak coverage + dedicated RET/NDR'],
      ['Verve Botanics', 'Charlie Pod', 'Growth', 'Two specialists sharing CS and ACC with staggered weekly offs for 365-day coverage'],
      ['Solstice Coffee', 'Charlie Pod', 'Growth', 'Two specialists handling CS and ACC/RET independently'],

      // Single-resource brands (16 = 80%)
      ['Opal Glow', 'Alpha Pod', 'Standard', 'Single-resource beauty brand shared with Nectar Rituals under Kabir Nair'],
      ['Nectar Rituals', 'Alpha Pod', 'Standard', 'Single-resource skincare brand under Kabir Nair'],
      ['Velvet Dew', 'Alpha Pod', 'Growth', 'Dedicated single specialist (Neha Joshi) managing CS, ACC & NDR'],
      ['Saffron Botanicals', 'Alpha Pod', 'Standard', 'Dedicated single specialist (Siddharth Rao) with Tue weekly off'],
      ['Aura Mist', 'Alpha Pod', 'Standard', 'Dedicated single specialist (Pooja Menon)'],

      ['AeroStride', 'Bravo Pod', 'Growth', 'Dedicated footwear brand (Aarav Mehta) operating 6 days excl. holidays'],
      ['Hearth & Loom', 'Bravo Pod', 'Standard', 'Dedicated home textiles brand (Tanvi Kapoor)'],
      ['Veloce Cycle', 'Bravo Pod', 'Growth', '365-day cycling apparel brand (Arjun Bhatia)'],
      ['Driftwood Surf', 'Bravo Pod', 'Standard', 'Dedicated coastal lifestyle brand (Sneha Pillai)'],
      ['Cove Optics', 'Bravo Pod', 'Standard', 'Dedicated eyewear brand (Karan Gill)'],
      ['ThreadCraft', 'Bravo Pod', 'Standard', 'Dedicated basics apparel brand (Nandini Bose)'],

      ['TerraBrew', 'Charlie Pod', 'Standard', 'Dedicated artisanal tea & coffee brand (Aishwarya Roy)'],
      ['Crisp Pantry', 'Charlie Pod', 'Growth', 'Dedicated healthy snacks brand (Varun Khanna)'],

      ['Pebble Baby', 'Delta Pod', 'Growth', 'Single-resource baby essentials brand (Omkar Jadhav)'],
      ['Bramble Kids', 'Delta Pod', 'Standard', 'Single-resource kids gear brand (Lavanya Reddy)'],
      ['Nimbus Sleep', 'Delta Pod', 'Growth', '365-day mattress & sleep accessories brand (Farhan Siddiqui)'],
    ];

    const brandIds: Record<string, number> = {};
    for (const [name, podName, tier, notes] of brandDefs) {
      const res = insertBrand.run(name, podIds[podName], tier, notes);
      brandIds[name] = Number(res.lastInsertRowid);
    }

    // 5. Brand Process Rules
    const insertRule = db.prepare(`
      INSERT INTO brand_process_rules (
        brand_id, process_id, calendar_mode, min_staff, peak_days_json, peak_min_staff
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    const addRule = (
      brand: string,
      proc: string,
      mode: '365_days' | 'except_public_holidays' | 'sundays_and_holidays_off',
      minStaff = 1,
      peakDays: number[] = [],
      peakMinStaff = minStaff
    ) => {
      insertRule.run(
        brandIds[brand],
        procIds[proc],
        mode,
        minStaff,
        JSON.stringify(peakDays),
        peakMinStaff
      );
    };

    // Multi-employee brand rules
    addRule('Lumina Skin', 'CS', '365_days', 1);
    addRule('Lumina Skin', 'ACC', 'except_public_holidays', 1);
    addRule('Lumina Skin', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('Kinetix Gear', 'CS', '365_days', 1, [1, 5], 2); // Mon & Fri peak requires 2 CS
    addRule('Kinetix Gear', 'RET', 'except_public_holidays', 1);
    addRule('Kinetix Gear', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('Verve Botanics', 'CS', '365_days', 1);
    addRule('Verve Botanics', 'ACC', '365_days', 1);

    addRule('Solstice Coffee', 'CS', 'except_public_holidays', 1);
    addRule('Solstice Coffee', 'ACC', 'sundays_and_holidays_off', 1);
    addRule('Solstice Coffee', 'RET', 'sundays_and_holidays_off', 1);

    // Single-resource brand rules (16 brands)
    addRule('Opal Glow', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Opal Glow', 'ACC', 'sundays_and_holidays_off', 1);
    addRule('Nectar Rituals', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Nectar Rituals', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('Velvet Dew', 'CS', 'except_public_holidays', 1);
    addRule('Velvet Dew', 'ACC', 'sundays_and_holidays_off', 1);
    addRule('Velvet Dew', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('Saffron Botanicals', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Saffron Botanicals', 'RET', 'sundays_and_holidays_off', 1);

    addRule('Aura Mist', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Aura Mist', 'ACC', 'sundays_and_holidays_off', 1);

    addRule('AeroStride', 'CS', 'except_public_holidays', 1);
    addRule('AeroStride', 'ACC', 'sundays_and_holidays_off', 1);
    addRule('AeroStride', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('Hearth & Loom', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Hearth & Loom', 'ACC', 'sundays_and_holidays_off', 1);

    addRule('Veloce Cycle', 'CS', '365_days', 1); // Intentional single-resource 365-day brand needing backup on weekly off
    addRule('Veloce Cycle', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('Driftwood Surf', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Driftwood Surf', 'RET', 'sundays_and_holidays_off', 1);

    addRule('Cove Optics', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Cove Optics', 'NDR', 'sundays_and_holidays_off', 1);

    addRule('ThreadCraft', 'CS', 'sundays_and_holidays_off', 1);
    addRule('ThreadCraft', 'OPS', 'sundays_and_holidays_off', 1);

    addRule('TerraBrew', 'CS', 'sundays_and_holidays_off', 1);
    addRule('TerraBrew', 'ACC', 'sundays_and_holidays_off', 1);

    addRule('Crisp Pantry', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Crisp Pantry', 'RET', 'sundays_and_holidays_off', 1);

    addRule('Pebble Baby', 'CS', 'except_public_holidays', 1);
    addRule('Pebble Baby', 'ACC', 'sundays_and_holidays_off', 1);

    addRule('Bramble Kids', 'CS', 'sundays_and_holidays_off', 1);
    addRule('Bramble Kids', 'OPS', 'sundays_and_holidays_off', 1);

    addRule('Nimbus Sleep', 'CS', '365_days', 1);
    addRule('Nimbus Sleep', 'NDR', 'sundays_and_holidays_off', 1);

    // 6. Assignments
    const insertAssign = db.prepare(`
      INSERT INTO assignments (employee_id, brand_id, process_id, is_primary)
      VALUES (?, ?, ?, ?)
    `);
    const assign = (emp: string, brand: string, proc: string, primary = 1) => {
      insertAssign.run(empIds[emp], brandIds[brand], procIds[proc], primary);
    };

    // Lumina Skin (3 employees, separate processes)
    assign('Meera Iyer', 'Lumina Skin', 'CS');
    assign('Rohan Deshmukh', 'Lumina Skin', 'ACC');
    assign('Ishita Verma', 'Lumina Skin', 'NDR');

    // Kinetix Gear (3 employees, 2 overlapping on CS + 1 on RET/NDR)
    assign('Zoya Khan', 'Kinetix Gear', 'CS');
    assign('Pranav Kulkarni', 'Kinetix Gear', 'CS');
    assign('Shruti Tiwari', 'Kinetix Gear', 'RET');
    assign('Shruti Tiwari', 'Kinetix Gear', 'NDR');

    // Verve Botanics (2 employees, both share CS + ACC)
    assign('Riya Kulkarni', 'Verve Botanics', 'CS');
    assign('Riya Kulkarni', 'Verve Botanics', 'ACC');
    assign('Aditya Joshi', 'Verve Botanics', 'CS');
    assign('Aditya Joshi', 'Verve Botanics', 'ACC');

    // Solstice Coffee (2 employees, separate processes)
    assign('Simran Kaur', 'Solstice Coffee', 'CS');
    assign('Nikhil Hegde', 'Solstice Coffee', 'ACC');
    assign('Nikhil Hegde', 'Solstice Coffee', 'RET');

    // Single-resource brands (16 brands)
    assign('Kabir Nair', 'Opal Glow', 'CS');
    assign('Kabir Nair', 'Opal Glow', 'ACC');
    assign('Kabir Nair', 'Nectar Rituals', 'CS');
    assign('Kabir Nair', 'Nectar Rituals', 'NDR');

    assign('Neha Joshi', 'Velvet Dew', 'CS');
    assign('Neha Joshi', 'Velvet Dew', 'ACC');
    assign('Neha Joshi', 'Velvet Dew', 'NDR');

    assign('Siddharth Rao', 'Saffron Botanicals', 'CS');
    assign('Siddharth Rao', 'Saffron Botanicals', 'RET');

    assign('Pooja Menon', 'Aura Mist', 'CS');
    assign('Pooja Menon', 'Aura Mist', 'ACC');

    assign('Aarav Mehta', 'AeroStride', 'CS');
    assign('Aarav Mehta', 'AeroStride', 'ACC');
    assign('Aarav Mehta', 'AeroStride', 'NDR');

    assign('Tanvi Kapoor', 'Hearth & Loom', 'CS');
    assign('Tanvi Kapoor', 'Hearth & Loom', 'ACC');

    assign('Arjun Bhatia', 'Veloce Cycle', 'CS');
    assign('Arjun Bhatia', 'Veloce Cycle', 'NDR');

    assign('Sneha Pillai', 'Driftwood Surf', 'CS');
    assign('Sneha Pillai', 'Driftwood Surf', 'RET');

    assign('Karan Gill', 'Cove Optics', 'CS');
    assign('Karan Gill', 'Cove Optics', 'NDR');

    assign('Nandini Bose', 'ThreadCraft', 'CS');
    assign('Nandini Bose', 'ThreadCraft', 'OPS');

    assign('Aishwarya Roy', 'TerraBrew', 'CS');
    assign('Aishwarya Roy', 'TerraBrew', 'ACC');

    assign('Varun Khanna', 'Crisp Pantry', 'CS');
    assign('Varun Khanna', 'Crisp Pantry', 'RET');

    assign('Omkar Jadhav', 'Pebble Baby', 'CS');
    assign('Omkar Jadhav', 'Pebble Baby', 'ACC');

    assign('Lavanya Reddy', 'Bramble Kids', 'CS');
    assign('Lavanya Reddy', 'Bramble Kids', 'OPS');

    assign('Farhan Siddiqui', 'Nimbus Sleep', 'CS');
    assign('Farhan Siddiqui', 'Nimbus Sleep', 'NDR');

    // 7. Public Holidays
    const insertHoliday = db.prepare('INSERT INTO public_holidays (date, name) VALUES (?, ?)');
    insertHoliday.run('2026-12-25', 'Christmas Day');
    insertHoliday.run('2027-01-01', "New Year's Day");
    insertHoliday.run('2027-01-26', 'Republic Day');

    // 8. Sample Approved Leaves & Comp-Offs for Dec 2026
    const insertLeave = db.prepare(`
      INSERT INTO leaves (employee_id, start_date, end_date, leave_type, status, reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertLeave.run(
      empIds['Aarav Mehta'],
      '2026-12-14',
      '2026-12-15',
      'planned_leave',
      'approved',
      'Family wedding travel (single-resource brand AeroStride)'
    );
    insertLeave.run(
      empIds['Riya Kulkarni'],
      '2026-12-21',
      '2026-12-21',
      'comp_off',
      'approved',
      'Comp-off for extra weekend campaign support (Verve Botanics)'
    );
    insertLeave.run(
      empIds['Kabir Nair'],
      '2026-12-28',
      '2026-12-29',
      'planned_leave',
      'approved',
      'Year-end planned leave (impacts both Opal Glow and Nectar Rituals)'
    );
    insertLeave.run(
      empIds['Zoya Khan'],
      '2026-12-18',
      '2026-12-18',
      'planned_leave',
      'approved',
      'Personal appointment on Friday peak day (Kinetix Gear CS)'
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  seedCompanyEventsIfEmpty(db);
}

export function seedCompanyEventsIfEmpty(db: DatabaseSync): void {
  const cntRow = db.prepare('SELECT COUNT(*) as cnt FROM company_events').get() as { cnt: number };
  if (cntRow.cnt > 0) {
    return;
  }

  const getPodId = (name: string) =>
    (db.prepare('SELECT id FROM pods WHERE name = ?').get(name) as { id: number } | undefined)?.id ?? null;
  const getBrandId = (name: string) =>
    (db.prepare('SELECT id FROM brands WHERE name = ?').get(name) as { id: number } | undefined)?.id ?? null;
  const getEmpId = (name: string) =>
    (db.prepare('SELECT id FROM employees WHERE name = ?').get(name) as { id: number } | undefined)?.id ?? null;

  const insertEvent = db.prepare(`
    INSERT INTO company_events (
      event_date, category, severity, status, title, description,
      pod_id, brand_id, employee_id, owner_name, source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seeds: Array<[
    string,
    string,
    string,
    string,
    string,
    string,
    number | null,
    number | null,
    number | null,
    string,
    string
  ]> = [
    [
      '2026-12-01',
      'audit',
      'info',
      'resolved',
      'December 2026 Baseline Roster Published',
      'Generated baseline monthly schedule across 4 pods, 34 employees, and 20 D2C brands with live conflict validation.',
      null,
      null,
      null,
      'Ops Manager',
      'system',
    ],
    [
      '2026-12-05',
      'sla_review',
      'warning',
      'open',
      'Kinetix Gear Peak-Day CS Staffing Audit',
      'Mondays and Fridays require 2 CS specialists simultaneously. Verify Zoya Khan and Pranav Kulkarni overlap before Dec 18.',
      getPodId('Delta Pod'),
      getBrandId('Kinetix Gear'),
      getEmpId('Zoya Khan'),
      'Rajeshwar Patil',
      'manual',
    ],
    [
      '2026-12-08',
      'policy_update',
      'warning',
      'in_progress',
      'Single-Resource 365-Day Backup Coverage Rule',
      'Veloce Cycle (CS) operates 365 days with 1 primary specialist. Bravo Pod float specialist Harsh Vardhan designated as weekly-off backup.',
      getPodId('Bravo Pod'),
      getBrandId('Veloce Cycle'),
      getEmpId('Arjun Bhatia'),
      'Vikram Malhotra',
      'manual',
    ],
    [
      '2026-12-12',
      'client_escalation',
      'critical',
      'open',
      'AeroStride Single-Resource Leave Mitigation (Dec 14–15)',
      'Aarav Mehta planned wedding travel affects AeroStride CS, ACC, and NDR. Confirm Bravo Pod float cover across both days.',
      getPodId('Bravo Pod'),
      getBrandId('AeroStride'),
      getEmpId('Aarav Mehta'),
      'Vikram Malhotra',
      'system',
    ],
    [
      '2026-12-15',
      'onboarding',
      'info',
      'resolved',
      'Solstice Coffee Retention Process Activation',
      'RET workflow activated on Sundays & Public Holidays Off schedule under Nikhil Hegde in Charlie Pod.',
      getPodId('Charlie Pod'),
      getBrandId('Solstice Coffee'),
      getEmpId('Nikhil Hegde'),
      'Priya Nair',
      'manual',
    ],
    [
      '2026-12-18',
      'roster_change',
      'info',
      'in_progress',
      'Christmas Day 365-Day Brand Coverage Roster Check',
      'Brands on 365_days mode (Lumina Skin CS, Kinetix Gear CS, Verve Botanics, Veloce Cycle CS, Nimbus Sleep CS) scheduled for Dec 25 holiday coverage.',
      null,
      null,
      null,
      'Ops Manager',
      'manual',
    ],
    [
      '2026-12-20',
      'audit',
      'warning',
      'open',
      'Multi-Brand Cascade Risk: Kabir Nair Year-End Leave',
      'Kabir Nair covers both Opal Glow and Nectar Rituals. Planned leave on Dec 28–29 requires Alpha Pod backup allocation.',
      getPodId('Alpha Pod'),
      getBrandId('Opal Glow'),
      getEmpId('Kabir Nair'),
      'Ananya Sharma',
      'system',
    ],
    [
      '2026-12-22',
      'operations',
      'info',
      'open',
      'Q1 2027 Pod Capacity & Cross-Training Sync',
      'Review specialist skill certifications (CS, ACC, NDR, RET, OPS) across all 4 pods prior to January 2027 roster lock.',
      null,
      null,
      null,
      'Ops Manager',
      'manual',
    ],
  ];

  for (const s of seeds) {
    insertEvent.run(...s);
  }
}
