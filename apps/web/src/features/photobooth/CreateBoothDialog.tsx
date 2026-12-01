"use client";

import { generateRoomCode } from "@magnolia/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button } from "@/components/ui/styles";
import { saveDisplayName, useDisplayName } from "./displayName";
import { NameField } from "./NameField";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function CreateBoothDialog({ open, onClose }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create a booth"
      description="You'll get a code and a link to send your partner."
    >
      <CreateForm />
    </Dialog>
  );
}

function CreateForm() {
  const router = useRouter();
  const remembered = useDisplayName();
  const [name, setName] = useState<string | null>(null); // null = untouched, show the remembered name

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        saveDisplayName(name ?? remembered);
        // TODO(rooms PR): ask the realtime server to create the room instead of picking a code here.
        router.push(`/photobooth/${generateRoomCode()}`);
      }}
    >
      <NameField value={name ?? remembered} onChange={setName} autoFocus />
      <button type="submit" className={`${button.primary} w-full`}>
        Create booth
      </button>
    </form>
  );
}
