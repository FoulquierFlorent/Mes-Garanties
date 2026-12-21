import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { OS } from "./push-provider.server";
type Device = {
  session_id: string;
  user_id: string;
  token: string;
  platform: OS;
  last_day: string | null;
  updated_at: string;
  lease: string | null;
  lease_until: string | null;
  last_test_at: string | null;
};
type PushDB = Database & {
  public: {
    Tables: {
      push_devices: {
        Row: Device;
        Insert: Partial<Device>;
        Update: Partial<Device>;
        Relationships: [];
      };
    };
    Functions: {
      set_push_device: {
        Args: { sid: string; person: string; os: OS; device_token: string };
        Returns: boolean;
      };
      claim_push_test: {
        Args: { sid: string; person: string; os: OS };
        Returns: Pick<Device, "token" | "platform" | "last_test_at">[];
      };
      claim_push_device: {
        Args: { sid: string; person: string; day_key: string };
        Returns: Pick<Device, "platform" | "token" | "lease">[];
      };
    };
  };
};
export const pushDB = supabaseAdmin as unknown as SupabaseClient<PushDB>;
