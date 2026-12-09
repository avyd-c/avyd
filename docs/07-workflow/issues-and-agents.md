# Issue و عامل‌ها

<div dir="rtl">

## Issue (GitHub)

- Labels: `type:`, `area:`, `priority:`, `size:`, `status:`.
- `status:ready` برای pick up.
- Selection: status:ready → priority high→med→low → size S→M → oldest first.
- size:L قابل خودکار نیست — باید split شود.
- area:both → contract agent اول.

## عامل‌ها

| agent | کاربرد |
| --- | --- |
| lead | عامل اصلی: تقسیم، واگذاری، یکپارچه‌سازی، سناریو، گزارش |
| recon | یک سؤال read-only |
| contract | تغییر wire |
| backend | backend/ |
| frontend | frontend/ |
| admin | admin/ |
| verify | lint/test/build |
| deploy | Docker deploy |
| review | review فقط‌خواندنی |

> کار روی `mobile/` فعلاً به‌صورت inline توسط `lead` و طبق `mobile/AGENTS.md` انجام می‌شود.
> چرخهٔ اجباری هر درخواست: `.opencode/skills/change-workflow/SKILL.md`.

## به‌روزرسانی

- تغییر گردش → این سند + PLAYBOOK.md

</div>
