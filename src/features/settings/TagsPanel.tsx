import { useState, type FormEvent } from "react";
import { Eye, Archive, Plus, Save, Tags } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { RunSettingAction } from "./actions";
import type { Tag } from "@shared/types";

import { useWallet } from "@/providers/wallet-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { finishAction } from "@/lib/async-event";
import { useDraftFields } from "@/hooks/use-draft-fields";
import { useConfirmDialog } from "@/hooks/use-confirm-dialog";
import { NativeSelect, Input, ColorInput, ConfirmDialog } from "@/components/ui/form";

type TagDraft = Omit<Tag, "id">;
export function TagsPanel({
  runSettingAction,
  busy,
}: {
  runSettingAction: RunSettingAction;
  busy: boolean;
}) {
  const navigate = useNavigate();
  const { dataset, addTag, deleteTag, updateTag, setRecordFilters, clearRecordFilters } =
    useWallet();
  const { confirm, confirmationProps } = useConfirmDialog();
  const [{ newTagName, newTagColor }, { newTagName: setNewTagName, newTagColor: setNewTagColor }] =
    useDraftFields(() => ({ newTagName: "", newTagColor: "#2563EB" }));

  const [tagDrafts, setTagDrafts] = useState<Record<string, TagDraft>>({});
  function openRecords(filters: Parameters<typeof setRecordFilters>[0]) {
    clearRecordFilters();
    setRecordFilters(filters);
    void navigate("/records");
  }

  function getTagDraft(tag: Tag): TagDraft {
    return (
      tagDrafts[tag.id] ?? {
        name: tag.name,
        color: tag.color,
        isActive: tag.isActive,
      }
    );
  }

  function updateTagDraft(tagId: string, patch: Partial<TagDraft>) {
    const currentTag = dataset.tags.find((tag) => tag.id === tagId);
    if (!currentTag) return;

    setTagDrafts((current) => {
      const currentDraft =
        current[tagId] ??
        ({
          name: currentTag.name,
          color: currentTag.color,
          isActive: currentTag.isActive,
        } satisfies TagDraft);

      return {
        ...current,
        [tagId]: {
          ...currentDraft,
          ...patch,
        },
      };
    });
  }

  function clearTagDraft(tagId: string) {
    setTagDrafts((current) => {
      const next = { ...current };
      delete next[tagId];
      return next;
    });
  }

  async function handleAddTag(event: FormEvent) {
    event.preventDefault();
    const name = newTagName.trim();
    if (!name) return;

    if (
      !(await runSettingAction(
        () =>
          addTag({
            name,
            color: newTagColor,
            isActive: true,
          }),
        {
          singleFlight: "tag-create",
          processing: "Creating tag...",
          success: "Tag created",
          error: "Could not create tag",
        },
      ))
    )
      return;
    setNewTagName("");
    setNewTagColor("#2563EB");
  }

  async function handleSaveTag(tag: Tag) {
    const draft = getTagDraft(tag);
    const name = draft.name.trim();
    if (!name) return;

    if (
      !(await runSettingAction(
        () =>
          updateTag(tag.id, {
            ...draft,
            name,
          }),
        {
          singleFlight: `tag-save:${tag.id}`,
          processing: "Saving tag...",
          success: "Tag saved",
          error: "Could not save tag",
        },
      ))
    )
      return;
    clearTagDraft(tag.id);
  }

  async function handleDeleteTag(tagId: string) {
    const tag = dataset.tags.find((t) => t.id === tagId);
    if (
      !tag ||
      !(await confirm({
        title: "Archive tag?",
        description:
          tag.name +
          " will be hidden from new records. Past links will be kept. Restore it in Settings → Archive.",
        confirmLabel: "Archive tag",
      }))
    )
      return;

    if (
      !(await runSettingAction(() => deleteTag(tagId), {
        singleFlight: `tag-delete:${tagId}`,
        processing: "Archiving tag...",
        success: "Tag archived",
        error: "Could not archive tag",
      }))
    )
      return;
    clearTagDraft(tagId);
  }

  return (
    <>
      {" "}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Tags className="h-4 w-4" />
            Tags
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <form
              className="grid gap-2 grid-cols-[minmax(0,1fr)_auto_auto]"
              onSubmit={(event) => {
                finishAction(handleAddTag(event));
              }}
            >
              <fieldset disabled={busy} className="contents">
                <Input
                  value={newTagName}
                  onChange={(event) => setNewTagName(event.target.value)}
                  placeholder="New tag"
                  aria-label="New tag"
                />
                <ColorInput
                  value={newTagColor}
                  onChange={(event) => setNewTagColor(event.target.value)}
                  aria-label="New tag color"
                />
                <Button type="submit">
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </fieldset>
            </form>

            <div className="space-y-2">
              {dataset.tags.map((tag) => {
                const draft = getTagDraft(tag);
                const isDirty =
                  draft.name !== tag.name ||
                  draft.color !== tag.color ||
                  draft.isActive !== tag.isActive;

                return (
                  <div
                    key={tag.id}
                    className="grid min-w-0 gap-2 rounded-xl border p-3 grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_minmax(0,1fr)_110px_auto_auto_auto]"
                  >
                    <ColorInput
                      value={draft.color}
                      onChange={(event) => updateTagDraft(tag.id, { color: event.target.value })}
                      aria-label={`${tag.name} color`}
                    />
                    <Input
                      value={draft.name}
                      onChange={(event) => updateTagDraft(tag.id, { name: event.target.value })}
                      placeholder="Name"
                      aria-label={tag.name + " name"}
                    />
                    <NativeSelect
                      aria-label={tag.name + " status"}
                      value={draft.isActive ? "active" : "inactive"}
                      onChange={(event) =>
                        updateTagDraft(tag.id, {
                          isActive: event.target.value === "active",
                        })
                      }
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </NativeSelect>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`View records for ${tag.name}`}
                      title="View records"
                      onClick={() => openRecords({ tagId: tag.id, type: "all" })}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      aria-label={`Save ${tag.name}`}
                      title="Save"
                      disabled={!isDirty}
                      onClick={() => {
                        finishAction(handleSaveTag(tag));
                      }}
                    >
                      <Save className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Archive ${tag.name}`}
                      title="Archive"
                      onClick={() => {
                        finishAction(handleDeleteTag(tag.id));
                      }}
                    >
                      <Archive className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>
      {confirmationProps.open && <ConfirmDialog {...confirmationProps} />}
    </>
  );
}
