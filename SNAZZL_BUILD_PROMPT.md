# Snazzl: build brief for Claude Code

Build "Snazzl", an internal dashboard web app for our team. Read this whole brief,
then propose a plan and the database schema. Wait for my approval before writing code.

## Look
Simple, minimal, neat. Light theme, plenty of white space, one accent colour
(indigo #3446C8), Inter font. Left sidebar. Works on desktop and mobile.
Currency is INR (show large figures in lakh). Timezone is Asia/Kolkata.

## Departments
Technology, Marketing, Operations, Finance, Business Relations.
The Super Admin can add or rename departments.

## Roles
Enforce permissions in the database (row-level security), not only in the UI.

| Role | Can see | Can do |
|---|---|---|
| Super Admin | Everything | Manage users, departments, budgets; assign tasks; approve expenses; schedule meetings |
| Department Head | Own department | Manage its projects, tasks, KPIs; approve its expenses; schedule meetings |
| Finance | All money records, plus own tasks | Mark expenses paid, close settlement periods, export |
| Team Member | Own tasks, projects they work on, meetings, own expense claims | Add own tasks, update progress, submit expenses |

The Finance department head has both the Department Head and Finance roles.

## Structure
Technology: Department > Project > Task (no feature level).
Other departments have no projects: Department > Task.
Task: title, description, assignee, priority, effort (S/M/L), due date,
status (To do, In progress, In review, Blocked, Done).
Project progress is calculated from its tasks, weighted by effort.
Every Technology task belongs to a project.

## Modules
1. **Overview**: KPI cards, department progress table, overdue tasks, planned vs
   spent chart, upcoming meetings, pending settlements.
2. **KPIs**: per department and per person, with target, actual, unit, owner,
   period, trend and status. Filter by department. Every KPI must have a written
   definition (what is counted, formula, period), shown next to it.
   **Weekly targets** (Monday to Sunday): the head sets them per person; progress
   is counted from logged activity.
3. **Projects**: Technology only, inside its dashboard, each listing its
   tasks. Only the Technology head and Super Admin create projects.
   No separate sidebar item.
4. **Tasks**: workload per person, list and board views, filter by department.
   Tasks are assigned from inside a department's dashboard (Super Admin opens the
   department, then assigns). The assignee list shows that department's people;
   in Technology, choosing a project is required. Overview and Tasks only link
   to the departments.
5. **Budget**: monthly budget per department and project, planned vs spent charts,
   spend by category, alerts at 80% and 100%. Department filter, with a
   department-wise table (planned, spent, remaining, used) and drill-down.
6. **Settlements** (money only):
   - Each cost has: amount, date, category, department, project (optional),
     payee, note, receipt upload.
   - Categories (editable): Vendor payments, Software and subscriptions,
     Marketing and ads, Travel, Reimbursements, Office and operations, Salaries, Other.
   - Salary records are visible only to Super Admin and Finance, including in
     totals drill-downs and exports.
   - Flow: Submitted > Approved > Paid, or Rejected with a reason.
     Nobody approves their own expense.
   - Weekly (Monday to Sunday) and monthly views, with totals by department and
     category. Finance can close a period, which locks it. Export to CSV.
   - The app records payments only. It does not move money.
7. **People**: tasks completed, on-time %, effort delivered, manager's review.
   Team Members do not see this module or any performance data.
8. **Meetings**: Super Admin and Department Heads connect Google Calendar (OAuth).
   Invite by department (one, several or all; everyone in them is added by email)
   or pick individual people, including one-to-one. Show the invitee list before
   sending, create a Google Meet link and send the invites. We use Google Workspace.
   Super Admin can invite anyone. Department Heads can invite their whole team,
   and individuals from other departments, but not another whole department.
   Team Members only receive invites.

## Department dashboards
Each department can have its own dashboard. Build them one at a time.
- Technology: KPIs, team, and its own projects and their tasks.
- Marketing, Operations, Finance: standard layout until we give feedback.
- Business Relations: see below.

## Business Relations dashboard
Sections:
1. Overview: brands onboarded, leads, catalogues done, pending claims, lead
   pipeline, count by owner, KPI definitions.
2. Brand acquisition, with every column from our Excel: brand, stage, remarks,
   lead name, role, phone number, lead status (call result), last contacted,
   next follow-up, Snazzl POC, location, sheet.
   Stages: Not set, Follow Up Required, Re Approach Required, Documents to be signed,
   Onboarded, Catalogue Uploaded, Denied Partnership.
   **A stage change cannot be saved without a remark.** Keep a history of every
   change (date, person, old stage, new stage, remark); never overwrite it.
   Enforce this in the database, not only on screen.
   Sharing: Aabhhieshek has his own list. Ankith and Rohan both see all of the
   "Ankith, Rohan" list; Rahul and Lokesh all of "Rahul, Lokesh"; Rohith and PV all
   of "Rohith, PV". A shared brand is ONE record, so partners see each other's
   updates. The head sees everything and can filter by person.
3. Onboarded brands: category (Men, Women, Kids, Mixed, Other), contact, area, map
   link, date, agreement, commission %, catalogue (Pending, Half done, Done).
   Moving a lead to Onboarded creates this record.
4. Partner credentials: brand, contact, email, phone, map link, password, status.
   - Passwords are visible ONLY to Super Admin and the Business Relations head.
     Store them encrypted, never in plain text, never in code or logs. Hide by
     default, reveal one at a time, log every view and change, and exclude them from
     exports. Enforce on the server so other roles can never receive them.
   - Status (colour): Details needed (orange; BR updates partner details) >
     Ready to onboard (blue; Operations has updated the catalogue) >
     Onboarded (green; catalogue onboarding complete).
     Operations can mark a catalogue updated but cannot see credentials.
5. Expenses: the same records as Settlements (date, paid by, description, amount,
   receipt, status). No separate copy.
6. Weekly targets: brands contacted, follow-ups done, brands onboarded,
   catalogues completed. Starting values per person: 20, 15, 2, 3 (editable).

Import: write a one-time script for our Excel file. Import passwords straight into the
encrypted store, without printing them. Take partner status from the row colour.
Skip total rows and the colour legend. Show me a preview and a list of problems (duplicate brands, swapped
day/month dates, missing commission, inconsistent categories, inappropriate
remarks) before saving. Keep the Excel file out of the code repository.

## Business Relations head view
Only their department: Overview, Tasks (assign), Brand acquisition (all lists),
Onboarded brands, Partner credentials, Expenses (approve or reject), Weekly targets
(set), Team (brands, updates, pending claims), Meetings. The head is assigned later
by the Super Admin; build "make head" as a setting.
Expenses are approved by the department head or Super Admin. A head's own expense
goes to the Super Admin.

## Business Relations team member view
Each person sees only their own: My day (counts and weekly target progress),
My brands (all columns; change stage with a
required remark), My tasks (add own, update progress),
My expenses (submit, see status), Meetings (invites only). No performance data.

## Team Member view
- Sections: My day, My tasks, Projects, Meetings, Claims.
- Can add their own tasks. They count immediately, with no approval (marked
  "Added by me", visible to the department head).
- Sees own weekly targets, without scores.
- Updates progress (0 to 100%), marks a task blocked (head is notified), adds notes.
- Sees no performance data: no scores, on-time %, KPIs or reviews. No company
  budget, settlements or other people's claims.

## Also
- Google sign-in, invite only, restricted to our company domain.
- Notifications for assignment, overdue tasks and expense status.
- Activity log for money and permission changes.

## Starting data
Business Relations has an Excel sheet (import above). Other departments have only
notebook records. So:
- A first-run setup: departments, invite people, opening budgets.
- Fast entry forms for projects, tasks and past expenses.
- Clear empty states. Keep demo data in a separate seed script, never in production.

## Tech
Next.js (TypeScript), Tailwind, Supabase (Postgres, Auth, Storage, row-level
security), Recharts, Google Calendar API.

## Phases
Finish, test and show me each phase before starting the next.
1. Sign-in, roles, departments, projects, tasks.
2. Overview, KPIs, Google Calendar meetings.
3. Budget, settlements, People.

For every phase, test that each role cannot read or change data it should not.
Tell me in plain steps what I must set up myself (Supabase project, Google Cloud
OAuth credentials, hosting). Never put secrets in the code.
