ARG FIBER_IMAGE=nervos/fiber:0.10.1
FROM ${FIBER_IMAGE}

COPY config.yml /usr/local/share/gonaki/config.yml
COPY --chmod=755 entrypoint.sh /usr/local/bin/gonaki-entrypoint.sh

ENV FIBER_HOME=/fiber \
    FIBER_AUTO_ACCEPT_CHANNEL_CKB_FUNDING_AMOUNT=30000000000

EXPOSE 8227 8228
VOLUME ["/fiber"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/gonaki-entrypoint.sh"]
