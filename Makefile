SHELL := /bin/sh
.DEFAULT_GOAL := setup

PYTHON ?= python3
VM_NAME ?= quotes-lab3
VM_IP ?=
URL ?= https://quotes.toscrape.com/scroll

export VM_NAME VM_IP URL
export ANSIBLE_CONFIG := $(CURDIR)/infra/ansible/ansible.cfg
export ANSIBLE_COLLECTIONS_PATH := $(CURDIR)/.lab/collections
export ANSIBLE_HOST_KEY_CHECKING := True

VENV := .lab/venv/bin
EXAMPLE := infra/ansible/inventories/hosts.example.yml

CLOUD := cloud
FRONTEND := cloud/frontend
SERVICE ?=

.PHONY: install dev lint test deploy smoke logs clean cloud-setup
.PHONY: setup provision run verify fault-test destroy ci
.PHONY: check-node syntax compose-check idempotence
.PHONY: ci-vm-host ci-vm recreate-test
.PHONY: lab3-install lab3-test lab3-lint lab3-deploy


# ==========================================
# лабораторная работа 4
# ==========================================

install:
	npm --prefix $(CLOUD) ci
	npm --prefix $(FRONTEND) ci

dev:
	case "$(SERVICE)" in \
		""|frontend) npm --prefix $(FRONTEND) run dev ;; \
		api) npm --prefix $(CLOUD) run api:dev -- --test-scheduled ;; \
		worker) npm --prefix $(CLOUD) run worker:dev ;; \
		*) echo "Unknown service"; exit 1 ;; \
	esac

lint:
	npm --prefix $(CLOUD) run typecheck
	npm --prefix $(FRONTEND) run lint

test:
	npm --prefix $(CLOUD) test

cloud-setup:
	npm --prefix $(CLOUD) run db:migrate
	npm --prefix $(CLOUD) run queue:setup

deploy: lint
	test -f $(CLOUD)/worker/.dev.vars
	test -f $(CLOUD)/api/.dev.vars
	test -f $(FRONTEND)/.vercel/project.json
	npm --prefix $(FRONTEND) run build
	cd $(CLOUD) && npm run worker:deploy -- --secrets-file worker/.dev.vars
	cd $(CLOUD) && npm run api:deploy -- --secrets-file api/.dev.vars
	cd $(FRONTEND) && npx vercel --prod

smoke:
	npm --prefix $(CLOUD) run smoke

logs:
	case "$(SERVICE)" in \
		""|api) npm --prefix $(CLOUD) run api:logs ;; \
		worker) npm --prefix $(CLOUD) run worker:logs ;; \
		queue) npm --prefix $(CLOUD) run queue:logs ;; \
		*) echo "Unknown service"; exit 1 ;; \
	esac

clean:
	rm -rf $(FRONTEND)/dist
	rm -rf $(CLOUD)/.wrangler
	rm -rf $(CLOUD)/api/.wrangler
	rm -rf $(CLOUD)/worker/.wrangler


# ==========================================
# лабораторная работа 3
# ==========================================

setup:
	$(PYTHON) tools/lab.py setup

provision: setup
	$(PYTHON) tools/lab.py provision

lab3-deploy: setup
	$(PYTHON) tools/lab.py deploy

run:
	$(PYTHON) tools/lab.py run

verify:
	$(PYTHON) tools/lab.py verify

fault-test:
	$(PYTHON) tools/lab.py fault-test

destroy:
	$(PYTHON) tools/lab.py destroy

check-node:
	$(PYTHON) tools/lab.py check-node

lab3-install: check-node
	npm ci

lab3-test: check-node
	npm test
	$(PYTHON) -m unittest discover -s test -p '*_test.py'

lab3-lint: setup
	$(VENV)/yamllint .
	$(VENV)/ansible-lint

syntax: setup
	@for playbook in bootstrap site deploy run verify fault-test; do \
		$(VENV)/ansible-playbook -i $(EXAMPLE) --syntax-check infra/ansible/playbooks/$$playbook.yml || exit $$?; \
	done
	$(PYTHON) -m py_compile tools/lab.py

compose-check:
	docker compose -f deploy/compose.yaml config --quiet

ci: lab3-lint syntax compose-check lab3-install lab3-test

idempotence: setup
	$(PYTHON) tools/lab.py idempotence

ci-vm-host:
	test -c /dev/kvm
	sudo snap install multipass
	@for attempt in $$(seq 1 60); do \
		if sudo /snap/bin/multipass list --format json; then exit 0; fi; \
		sleep 2; \
	done; \
	sudo journalctl -u snap.multipass.multipassd --no-pager -n 100; exit 1

ci-vm:
	$(MAKE) provision
	$(MAKE) idempotence
	$(MAKE) run verify
	$(MAKE) fault-test

recreate-test:
	$(MAKE) destroy
	$(MAKE) provision
	$(MAKE) run verify