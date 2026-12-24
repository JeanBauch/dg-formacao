// Where the seed's admin's signed-in browser state is kept between the setup
// that signs in and the tests that reuse it, as the holder's is. The folder is
// not committed: the state holds a live session of the E2E's database.
export const adminState = "e2e/.auth/admin.json";
