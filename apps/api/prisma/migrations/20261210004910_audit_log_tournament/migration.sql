-- Journal d'audit (#26) : rattaché au tournoi concerné, et protégé en ajout seul (ADR-0009).

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "tournament_id" UUID;

-- CreateIndex
CREATE INDEX "audit_logs_tournament_id_created_at_idx" ON "audit_logs"("tournament_id", "created_at");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Une entrée ne se modifie ni ne se supprime, même par erreur dans le code de l'API. Seule
-- exception : la mise à vide de l'auteur ou du tournoi quand ils sont supprimés (ON DELETE SET
-- NULL), pour que le journal survive à la suppression d'un compte.
CREATE FUNCTION "audit_logs_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW."id" = OLD."id"
    AND NEW."action" = OLD."action"
    AND NEW."entity_type" = OLD."entity_type"
    AND NEW."entity_id" = OLD."entity_id"
    AND NEW."before" IS NOT DISTINCT FROM OLD."before"
    AND NEW."after" IS NOT DISTINCT FROM OLD."after"
    AND NEW."created_at" = OLD."created_at"
    AND (NEW."actor_id" IS NOT DISTINCT FROM OLD."actor_id" OR NEW."actor_id" IS NULL)
    AND (NEW."tournament_id" IS NOT DISTINCT FROM OLD."tournament_id" OR NEW."tournament_id" IS NULL)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Le journal d''audit est en ajout seul : % refusé', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_logs_append_only"
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only"();
