import Link from 'next/link';
import { UiActionForm } from '@/components/ui/UiActionForm';
import { TemplateEditor } from '@/components/panel/templates/TemplateEditor';
import { loadOr404, requirePagePermission } from '@/features/auth/auth.guards';
import { getTemplateForEdit, listFonts } from '@/features/templates/templates.service';
import { deleteTemplateAction, duplicateTemplateAction } from '@/features/templates/templates.actions';

export const dynamic = 'force-dynamic';

export default async function TemplateEditPage({ params }: { params: { id: string } }) {
  const user = await requirePagePermission('tournament.create', `/panel/templates/${params.id}`);
  const template = await loadOr404(() => getTemplateForEdit(user, params.id));
  const fonts = await listFonts(user, template.ownerId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/panel/templates" className="text-sm text-muted hover:text-white">
          ← Шаблоны таблиц
        </Link>
        <div className="ml-auto flex flex-wrap gap-2">
          <UiActionForm action={duplicateTemplateAction} submitLabel="Дублировать" variant="ghost" className="flex">
            <input type="hidden" name="id" value={template.id} />
          </UiActionForm>
          <UiActionForm action={deleteTemplateAction} submitLabel="Удалить" variant="subtle" confirmLabel="Удалить шаблон" className="flex">
            <input type="hidden" name="id" value={template.id} />
          </UiActionForm>
        </div>
      </div>
      <TemplateEditor
        template={{ id: template.id, title: template.title, mode: template.mode, width: template.width, height: template.height, layout: template.layout }}
        fonts={fonts.map((f) => ({ id: f.id, label: f.label }))}
      />
    </div>
  );
}
