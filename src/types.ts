export type CalendarMode =
  | '365_days'
  | 'except_public_holidays'
  | 'sundays_and_holidays_off';

export type RosterStatus = 'W' | 'WO' | 'L' | 'CO' | 'PH' | 'BK';

export type LeaveType = 'planned_leave' | 'comp_off' | 'unavailable';
export type LeaveStatus = 'approved' | 'pending' | 'cancelled';

export type EventCategory =
  | 'operations'
  | 'roster_change'
  | 'client_escalation'
  | 'onboarding'
  | 'sla_review'
  | 'policy_update'
  | 'audit';
export type EventSeverity = 'info' | 'warning' | 'critical';
export type EventStatus = 'open' | 'in_progress' | 'resolved';

export interface CompanyEvent {
  id: number;
  event_date: string;
  category: EventCategory;
  severity: EventSeverity;
  status: EventStatus;
  title: string;
  description: string;
  pod_id: number | null;
  pod_name?: string | null;
  brand_id: number | null;
  brand_name?: string | null;
  employee_id: number | null;
  employee_name?: string | null;
  owner_name: string;
  source: 'manual' | 'system';
  created_at: string;
}

export interface Pod {
  id: number;
  name: string;
  lead_employee_id: number | null;
  lead_name?: string | null;
  description: string;
  member_count?: number;
}

export interface ProcessDef {
  id: number;
  code: string;
  name: string;
  description: string;
}

export interface Employee {
  id: number;
  name: string;
  email: string;
  role: 'specialist' | 'pod_lead' | 'ops_manager';
  pod_id: number;
  pod_name?: string;
  preferred_weekly_off: number; // 0 = Sun ... 6 = Sat
  max_working_days_per_week: number;
  shift_window: string;
  skills: string[]; // process codes
  active: number;
}

export interface Brand {
  id: number;
  name: string;
  pod_id: number;
  pod_name?: string;
  tier: 'Standard' | 'Growth' | 'Enterprise';
  notes: string;
}

export interface BrandProcessRule {
  id: number;
  brand_id: number;
  brand_name?: string;
  process_id: number;
  process_code?: string;
  process_name?: string;
  calendar_mode: CalendarMode;
  min_staff: number;
  peak_days: number[]; // weekday numbers 0..6
  peak_min_staff: number;
}

export interface Assignment {
  id: number;
  employee_id: number;
  employee_name?: string;
  pod_id?: number;
  pod_name?: string;
  brand_id: number;
  brand_name?: string;
  process_id: number;
  process_code?: string;
  process_name?: string;
  is_primary: number;
}

export interface PublicHoliday {
  id: number;
  date: string; // YYYY-MM-DD
  name: string;
}

export interface LeaveRecord {
  id: number;
  employee_id: number;
  employee_name?: string;
  pod_name?: string;
  start_date: string;
  end_date: string;
  leave_type: LeaveType;
  status: LeaveStatus;
  reason: string;
  created_at: string;
}

export interface RosterEntry {
  id: number;
  month: string;
  date: string;
  employee_id: number;
  status: RosterStatus;
  backup_for_brand_id: number | null;
  backup_for_brand_name?: string | null;
  backup_for_process_id: number | null;
  backup_for_process_code?: string | null;
  is_manual_override: number;
  notes: string;
}

export interface BackupSuggestion {
  employee_id: number;
  employee_name: string;
  pod_name: string;
  same_pod: boolean;
  has_skill: boolean;
  current_status: RosterStatus;
  current_brand_count: number;
  match_reason: string;
}

export type ConflictSeverity = 'critical' | 'warning';
export type ConflictCategory =
  | 'single_resource_gap'
  | 'insufficient_staffing'
  | 'multi_brand_cascade'
  | 'preference_override'
  | 'consecutive_days_exceeded';

export interface ConflictItem {
  id: string;
  severity: ConflictSeverity;
  category: ConflictCategory;
  date: string;
  brand_id: number | null;
  brand_name: string | null;
  process_id: number | null;
  process_code: string | null;
  employee_id: number | null;
  employee_name: string | null;
  title: string;
  explanation: string;
  affected_brands?: string[];
  suggested_backups: BackupSuggestion[];
}

export interface BrandDailyCoverage {
  date: string;
  brand_id: number;
  brand_name: string;
  pod_id: number;
  pod_name: string;
  process_id: number;
  process_code: string;
  process_name: string;
  calendar_mode: CalendarMode;
  required: number;
  actual: number;
  status: 'covered' | 'understaffed' | 'off_day';
  assigned_employee_ids: number[];
  working_employee_ids: number[];
  backup_employee_ids: number[];
}

export interface RosterMetrics {
  total_employees: number;
  total_brands: number;
  total_required_slots: number;
  covered_slots: number;
  coverage_rate: number;
  critical_conflicts: number;
  warning_conflicts: number;
  single_resource_brands: number;
  multi_resource_brands: number;
}

export interface MonthlyRosterPayload {
  month: string;
  days: string[];
  generated_at: string | null;
  entries: RosterEntry[];
  coverage: BrandDailyCoverage[];
  conflicts: ConflictItem[];
  metrics: RosterMetrics;
}

export interface BootstrapPayload {
  pods: Pod[];
  processes: ProcessDef[];
  employees: Employee[];
  brands: Brand[];
  rules: BrandProcessRule[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  leaves: LeaveRecord[];
  events: CompanyEvent[];
  available_months: string[];
}

export interface SwapProposal {
  id: string;
  date: string;
  brand_id: number;
  brand_name: string;
  process_id: number | null;
  process_code: string | null;
  recommended_employee_id: number;
  recommended_employee_name: string;
  current_status: string;
  rationale: string;
}

export interface SwapPlanResponse {
  month: string;
  strategy_summary: string;
  proposals: SwapProposal[];
}

export interface ParsedCommandResponse {
  action_type: 'create_leave' | 'update_rule' | 'create_holiday' | 'unsupported';
  summary: string;
  confidence_note: string;
  leave_payload?: {
    employee_id: number;
    employee_name: string;
    start_date: string;
    end_date: string;
    leave_type: LeaveType;
    reason: string;
  };
  rule_payload?: {
    rule_id: number;
    brand_id: number;
    brand_name: string;
    process_id: number;
    process_code: string;
    calendar_mode: CalendarMode;
    min_staff: number;
  };
  holiday_payload?: {
    date: string;
    name: string;
  };
}

export interface EmployeeWorkloadStat {
  employee_id: number;
  name: string;
  pod_name: string;
  role: string;
  working_days: number;
  backup_days: number;
  weekly_offs: number;
  leaves_and_co: number;
  max_consecutive_streak: number;
  assigned_brands_count: number;
  pref_off_overrides: number;
}

export interface FairnessAuditResponse {
  month: string;
  overall_assessment: string;
  flagged_risks: Array<{
    employee_name: string;
    pod_name: string;
    risk_level: 'high' | 'moderate';
    detail: string;
    recommendation: string;
  }>;
  workload_stats: EmployeeWorkloadStat[];
}

export interface HandoverDigestResponse {
  month: string;
  pod_name: string;
  lead_name: string;
  digest: string;
}

export interface LeaveImpactResponse {
  employee_id: number;
  employee_name: string;
  start_date: string;
  end_date: string;
  verdict: 'safe' | 'caution' | 'critical_gap';
  ai_assessment: string;
  affected_slots: Array<{
    date: string;
    brand_id: number;
    brand_name: string;
    process_id: number;
    process_code: string;
    required: number;
    remaining_available: number;
    status: 'covered_by_team' | 'gap_created';
    suggested_backups: BackupSuggestion[];
  }>;
}
