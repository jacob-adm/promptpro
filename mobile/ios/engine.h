/// Answers one JSON request. Give the answer back to promptpro_free. See mobile/engine/src/lib.rs.
char *promptpro_call(const char *request);
void promptpro_free(char *answer);
