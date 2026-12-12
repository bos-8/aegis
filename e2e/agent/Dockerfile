FROM mcr.microsoft.com/playwright:v1.65.1-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579
WORKDIR /runner
RUN npm install --no-audit --no-fund --no-package-lock --save-exact e2e@0.26.1 @e2e-dev/web@0.17.2 \
    && apt-get update && apt-get install -y --no-install-recommends libnss3-tools \
    && rm -rf /var/lib/apt/lists/*
ENV E2E_TELEMETRY_DISABLED=1 E2E_UPDATE_CHECK_DISABLED=1 DO_NOT_TRACK=1
COPY contest-entrypoint.sh /entrypoint.sh
ENTRYPOINT ["bash", "/entrypoint.sh"]
CMD ["run"]
