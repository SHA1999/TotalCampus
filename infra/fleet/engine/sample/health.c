/* Minimal, synthetic /health responder used only by the isolated Compose test. */
#include <arpa/inet.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
int main(void) {
    int server = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in addr = {.sin_family = AF_INET, .sin_port = htons(8000)};
    if (bind(server, (void *)&addr, sizeof(addr)) || listen(server, 8)) return 1;
    for (;;) {
        int client = accept(server, NULL, NULL);
        if (client < 0) return 1;
        char request[4096];
        if (read(client, request, sizeof(request)) > 0)
            dprintf(client, "HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n\r\n"
                    "{\"version\":\"%s\"}", getenv("VERSION"));
        close(client);
    }
}
