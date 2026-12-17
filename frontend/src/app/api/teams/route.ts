import { isNetwork } from "@/lib/networks";
import { answer, ApiError, bodyOf, change, hashSecret, newId, publicTeam, readMember, text } from "@/lib/teams.server";

/** Start a team: a name and its first member. Others join by link. */
export const POST = (req: Request) =>
  answer(async () => {
    const b = await bodyOf(req);
    if (!isNetwork(b.network) || b.network === "mainnet") throw new ApiError(400, "Teams work on Preview and Preprod only for now.");
    const network = b.network;
    const name = text(b.name, 40, "The team name");
    const member = await readMember(b.member);
    const secret = newId() + newId();
    return change((db) => {
      const id = newId();
      const team = (db.teams[id] = { id, network, name, members: [member], required: null, secrets: { [member.keyHash]: hashSecret(secret) } });
      return { team: publicTeam(team), secret };
    });
  });
