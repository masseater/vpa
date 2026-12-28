#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#ifdef _WIN32
#include <windows.h>
#else
#include <dlfcn.h>
#endif

typedef struct napi_env__ *napi_env;
typedef struct napi_value__ *napi_value;
typedef struct napi_callback_info__ *napi_callback_info;
typedef int napi_status;
typedef napi_value (*napi_callback)(napi_env, napi_callback_info);

#define PROTOCOL "blood-1"

enum { NAPI_OK = 0, NAPI_UINT8_ARRAY = 1, ANSWERED = 1, REFUSED = 2, ARGUMENTS = 2 };

extern uint8_t vpa_lintframe_rules(uint64_t target);
extern uint8_t vpa_lintframe_check(const uint8_t *input, size_t input_length, const uint8_t *calls,
                                   size_t calls_length, uint64_t target);
extern const char *blood_last_trap_msg(void);

static struct {
  napi_status (*create_function)(napi_env, const char *, size_t, napi_callback, void *, napi_value *);
  napi_status (*set_named_property)(napi_env, napi_value, const char *, napi_value);
  napi_status (*create_string_utf8)(napi_env, const char *, size_t, napi_value *);
  napi_status (*get_cb_info)(napi_env, napi_callback_info, size_t *, napi_value *, napi_value *, void **);
  napi_status (*get_typedarray_info)(napi_env, napi_value, int *, size_t *, void **, napi_value *, size_t *);
  napi_status (*get_value_string_utf8)(napi_env, napi_value, char *, size_t, size_t *);
  napi_status (*create_error)(napi_env, napi_value, napi_value, napi_value *);
  napi_status (*throw_value)(napi_env, napi_value);
  napi_status (*throw_error)(napi_env, const char *, const char *);
  napi_status (*throw_type_error)(napi_env, const char *, const char *);
} node;

struct answer {
  napi_env env;
  napi_value text;
};

static void *symbol(const char *name) {
#ifdef _WIN32
  return (void *)GetProcAddress(GetModuleHandleA(NULL), name);
#else
  return dlsym(RTLD_DEFAULT, name);
#endif
}

void vpa_lintframe_napi_answer(uint64_t target, const uint8_t *bytes, size_t length) {
  struct answer *answer = (struct answer *)(uintptr_t)target;
  if (node.create_string_utf8(answer->env, (const char *)bytes, length, &answer->text) != NAPI_OK) {
    answer->text = NULL;
  }
}

static napi_value settled(struct answer *answer, uint8_t status) {
  napi_value error;
  if (status == ANSWERED && answer->text != NULL) {
    return answer->text;
  }
  if (status == REFUSED && answer->text != NULL &&
      node.create_error(answer->env, NULL, answer->text, &error) == NAPI_OK) {
    node.throw_value(answer->env, error);
    return NULL;
  }
  if (status == ANSWERED || status == REFUSED) {
    node.throw_error(answer->env, NULL, "vpa-lintframe could not hand the answer to Node.js");
    return NULL;
  }
  node.throw_error(answer->env, NULL, blood_last_trap_msg());
  return NULL;
}

static napi_value version(napi_env env, napi_callback_info info) {
  (void)info;
  napi_value text;
  if (node.create_string_utf8(env, PROTOCOL, (size_t)-1, &text) != NAPI_OK) {
    return NULL;
  }
  return text;
}

static napi_value rules(napi_env env, napi_callback_info info) {
  (void)info;
  struct answer answer = {env, NULL};
  return settled(&answer, vpa_lintframe_rules((uint64_t)(uintptr_t)&answer));
}

static napi_value check(napi_env env, napi_callback_info info) {
  size_t count = ARGUMENTS;
  napi_value given[ARGUMENTS];
  int type = -1;
  size_t input_length = 0;
  void *input = NULL;
  size_t calls_length = 0;
  if (node.get_cb_info(env, info, &count, given, NULL, NULL) != NAPI_OK || count < ARGUMENTS ||
      node.get_typedarray_info(env, given[0], &type, &input_length, &input, NULL, NULL) != NAPI_OK ||
      type != NAPI_UINT8_ARRAY) {
    node.throw_type_error(env, NULL, "check takes the input as a Uint8Array and the rules as a string");
    return NULL;
  }
  if (node.get_value_string_utf8(env, given[1], NULL, 0, &calls_length) != NAPI_OK) {
    node.throw_type_error(env, NULL, "check takes the rules as a string");
    return NULL;
  }
  char *calls = malloc(calls_length + 1);
  if (calls == NULL) {
    node.throw_error(env, NULL, "vpa-lintframe could not hold the rules");
    return NULL;
  }
  node.get_value_string_utf8(env, given[1], calls, calls_length + 1, &calls_length);
  struct answer answer = {env, NULL};
  uint8_t status = vpa_lintframe_check(input_length == 0 ? NULL : input, input_length,
                                       calls_length == 0 ? NULL : (const uint8_t *)calls, calls_length,
                                       (uint64_t)(uintptr_t)&answer);
  free(calls);
  return settled(&answer, status);
}

static int exported(napi_env env, napi_value exports, const char *name, napi_callback callback) {
  napi_value function;
  return node.create_function(env, name, (size_t)-1, callback, NULL, &function) == NAPI_OK &&
         node.set_named_property(env, exports, name, function) == NAPI_OK;
}

uint64_t vpa_lintframe_napi_init(uint64_t env_bits, uint64_t exports_bits) {
  napi_env env = (napi_env)(uintptr_t)env_bits;
  napi_value exports = (napi_value)(uintptr_t)exports_bits;
  node.create_function = symbol("napi_create_function");
  node.set_named_property = symbol("napi_set_named_property");
  node.create_string_utf8 = symbol("napi_create_string_utf8");
  node.get_cb_info = symbol("napi_get_cb_info");
  node.get_typedarray_info = symbol("napi_get_typedarray_info");
  node.get_value_string_utf8 = symbol("napi_get_value_string_utf8");
  node.create_error = symbol("napi_create_error");
  node.throw_value = symbol("napi_throw");
  node.throw_error = symbol("napi_throw_error");
  node.throw_type_error = symbol("napi_throw_type_error");
  if (node.create_function == NULL || node.set_named_property == NULL || node.create_string_utf8 == NULL ||
      node.get_cb_info == NULL || node.get_typedarray_info == NULL || node.get_value_string_utf8 == NULL ||
      node.create_error == NULL || node.throw_value == NULL || node.throw_error == NULL ||
      node.throw_type_error == NULL) {
    return 0;
  }
  if (!exported(env, exports, "vpaLintframeVersion", version) || !exported(env, exports, "rules", rules) ||
      !exported(env, exports, "check", check)) {
    return 0;
  }
  return exports_bits;
}
