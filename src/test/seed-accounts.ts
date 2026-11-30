// The fictitious accounts of the seed (A1.8), kept in one place so the seed and
// the tests and E2E suites that sign in with them agree on every value. Their
// e-mails are of a domain reserved for documentation (RFC 2606), and their
// passwords exist only here and in the tests (RNF-QUA-02, RNF-SEG-14).
export const seedHolder = {
  name: "Titular Fictício",
  email: "titular@example.com",
  password: "senha-do-seed-1",
  // The account's own simulated IP, in a range RFC 5737 reserves for
  // documentation. Like the staff's below, it is a first or last address of its
  // range, which the tests' IP helper never issues, so the rate limit counts
  // the seed apart from any test.
  ip: "203.0.113.255",
};

// The staff of the seed (Conta de equipe), one account per staff role and one
// with both. Their passwords have the staff's 12 characters or more
// (RF-AUT-08).
export const seedAdmin = {
  name: "Admin Fictícia",
  email: "admin@example.com",
  password: "senha-do-seed-admin-1",
  roles: ["admin"],
  ip: "198.51.100.255",
};

export const seedInstructor = {
  name: "Instrutor Fictício",
  email: "instrutor@example.com",
  password: "senha-do-seed-instrutor-1",
  roles: ["instructor"],
  ip: "192.0.2.255",
};

export const seedInstructorAdmin = {
  name: "Instrutora e Admin Fictícia",
  email: "instrutora-admin@example.com",
  password: "senha-do-seed-dois-papeis-1",
  roles: ["instructor", "admin"],
  ip: "203.0.113.0",
};

// In the order the seed creates them: the admin first, who invites the others.
export const seedStaff = [seedAdmin, seedInstructor, seedInstructorAdmin];
