// Row types mirroring supabase/migrations. Keep in sync with the schema.
export type TaskStatus = "todo" | "in_progress" | "in_review" | "blocked" | "done";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskEffort = "S" | "M" | "L";
export type ProjectStatus = "active" | "on_hold" | "completed" | "archived";
export type DepartmentKind = "standard" | "business_relations";

export interface Department {
  id: string;
  name: string;
  slug: string;
  uses_projects: boolean;
  kind: DepartmentKind;
  catalogue_team: boolean;
  created_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  is_super_admin: boolean;
  active: boolean;
  created_at: string;
  job_title: string;
  work_phone: string;
  bio: string;
  profile_completed_at: string | null;
}

export interface DepartmentMember {
  user_id: string;
  department_id: string;
  is_head: boolean;
}

export interface Project {
  id: string;
  department_id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  start_date: string | null;
  due_date: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProjectProgress {
  project_id: string;
  progress: number;
  task_count: number;
  done_count: number;
  open_count: number;
  overdue_count: number;
}

export interface Task {
  id: string;
  department_id: string;
  project_id: string | null;
  title: string;
  description: string;
  assignee_id: string | null;
  priority: TaskPriority;
  effort: TaskEffort;
  due_date: string | null;
  status: TaskStatus;
  progress: number;
  added_by_self: boolean;
  created_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskNote {
  id: string;
  task_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface Invitation {
  id: string;
  email: string;
  full_name: string;
  department_id: string | null;
  is_head: boolean;
  department_ids: string[];
  head_department_ids: string[];
  roles: string[];
  make_super_admin: boolean;
  created_at: string;
  accepted_at: string | null;
}

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "in_review", label: "In review" },
  { value: "blocked", label: "Blocked" },
  { value: "done", label: "Done" },
];
export const TASK_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];
export const TASK_EFFORTS: { value: TaskEffort; label: string }[] = [
  { value: "S", label: "S (small)" },
  { value: "M", label: "M (medium)" },
  { value: "L", label: "L (large)" },
];
export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
];
export const EFFORT_WEIGHT: Record<TaskEffort, number> = { S: 1, M: 2, L: 3 };

export const statusLabel = (s: TaskStatus) => TASK_STATUSES.find((x) => x.value === s)?.label ?? s;
export const priorityLabel = (p: TaskPriority) => TASK_PRIORITIES.find((x) => x.value === p)?.label ?? p;
