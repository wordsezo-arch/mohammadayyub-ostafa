export * from "./generated/api/api";

import { z } from "zod";
import { GetCurrentAuthUserResponse } from "./generated/api/api";

const _userShape = GetCurrentAuthUserResponse.shape.user;
type _UserUnion = z.infer<typeof _userShape>;
export type AuthUser = NonNullable<_UserUnion>;
